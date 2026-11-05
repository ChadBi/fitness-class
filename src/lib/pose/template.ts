/**
 * 模板编解码。
 *
 * 为什么不用 Prisma 的 Json 列：
 *   3 分钟、10Hz、33 点的模板有约 18 万个数字。jsonb 会把每个数字存成一个
 *   独立的标量节点（20+ 字节开销），整行膨胀到 4–6MB，每次读取都要完整解析。
 *   这里量化成定长二进制存 bytea：每帧 166 字节，3 分钟约 300KB，读写零解析。
 *
 * 量化方式：
 *   x, y  → int16，×10000（保留 4 位小数，MediaPipe 原始精度也就这么多）
 *   vis   → uint8，×255
 *   越界值会被 clamp 并计数，计数写进 meta.clampCount 便于排查异常录制。
 *
 * 存的是**原始归一化坐标**，不是派生角度：将来换算法可以拿旧模板重算。
 */

import { LANDMARK_COUNT } from "./landmarks";
import { normalizeLandmarks, type NormLandmarks } from "./normalize";
import type { NormFrame } from "./resample";
import type {
  Landmark,
  PoseFrame,
  PoseLandmarks,
  RoutineSegment,
  RoutineTemplate,
  TemplateMeta,
} from "./types";

/** 每帧字节数：1 字节有效标志 + 33 点 × (int16 x + int16 y + uint8 vis) */
export const BYTES_PER_FRAME = 1 + LANDMARK_COUNT * 5;

const Q = 10000;
const CLAMP_LIMIT = 30000;

export interface EncodeResult {
  data: Uint8Array;
  frameCount: number;
  durationMs: number;
  /** 被 clamp 的坐标点数，正常录制应为 0 */
  clampCount: number;
}

/**
 * 编码模板。
 *
 * @param frames 原始关键点帧（t 为相对开始的毫秒数，递增）
 */
export function encodeTemplate(frames: readonly PoseFrame[]): EncodeResult {
  const count = frames.length;
  const data = new Uint8Array(count * BYTES_PER_FRAME);
  const view = new DataView(data.buffer);
  let clampCount = 0;

  for (let f = 0; f < count; f += 1) {
    const base = f * BYTES_PER_FRAME;
    const lms = frames[f].landmarks;

    if (!lms) {
      view.setUint8(base, 0);
      continue;
    }
    view.setUint8(base, 1);

    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const p = lms[i];
      const off = base + 1 + i * 5;
      if (!p) continue;

      const xq = quantize(p.x, Q, CLAMP_LIMIT);
      const yq = quantize(p.y, Q, CLAMP_LIMIT);
      if (xq !== Math.round(p.x * Q) || yq !== Math.round(p.y * Q)) clampCount += 1;

      view.setInt16(off, xq, true);
      view.setInt16(off + 2, yq, true);
      view.setUint8(off + 4, clampByte(Math.round((p.visibility || 0) * 255)));
    }
  }

  const lastT = count > 0 ? frames[count - 1].t : 0;

  return {
    data,
    frameCount: count,
    durationMs: Math.max(0, Math.round(lastT)),
    clampCount,
  };
}

/** 解码模板为可用的帧序列 */
export function decodeTemplate(
  data: Uint8Array,
  meta: TemplateMeta,
  segments: RoutineSegment[],
  sampleFps: number,
  frameCount: number
): RoutineTemplate {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const frames: (PoseLandmarks | null)[] = new Array(frameCount);
  const step = 1000 / (sampleFps > 0 ? sampleFps : 10);

  for (let f = 0; f < frameCount; f += 1) {
    const base = f * BYTES_PER_FRAME;
    if (base + BYTES_PER_FRAME > data.byteLength) {
      frames[f] = null;
      continue;
    }
    if (view.getUint8(base) === 0) {
      frames[f] = null;
      continue;
    }

    const lms: PoseLandmarks = new Array(LANDMARK_COUNT);
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const off = base + 1 + i * 5;
      lms[i] = {
        x: view.getInt16(off, true) / Q,
        y: view.getInt16(off + 2, true) / Q,
        z: 0,
        visibility: view.getUint8(off + 4) / 255,
      };
    }
    frames[f] = lms;
  }

  return {
    frameCount,
    sampleFps,
    durationMs: Math.round((frameCount * 1000) / (sampleFps > 0 ? sampleFps : 10)),
    meta,
    segments,
    frames,
  };
}

/**
 * 模板 → 归一化帧序列，供评分使用。
 *
 * 用 meta.aspect 还原录制时的宽高比，保证模板和学生的角度在同一几何口径下。
 */
export function templateToNormFrames(tpl: RoutineTemplate): NormFrame[] {
  const aspect = tpl.meta?.aspect || 1;
  const step = 1000 / (tpl.sampleFps > 0 ? tpl.sampleFps : 10);

  return tpl.frames.map((lms, i) => ({
    t: i * step,
    pts: lms ? normalizeLandmarks(lms as Landmark[], aspect) : null,
  }));
}

/** 单帧归一化（实时链路用） */
export function frameToNorm(
  lms: PoseLandmarks | null,
  aspect: number
): NormLandmarks | null {
  return lms ? normalizeLandmarks(lms as Landmark[], aspect) : null;
}

/* ─────────────────────────── 段落 ─────────────────────────── */

export interface SegmentBoundary {
  /** 分界时刻（毫秒）：该时刻开始一个新段落 */
  t: number;
  /** 新段落的名字；不填则自动命名为「第 N 段」 */
  name?: string;
}

/**
 * 由分界点生成段落。
 *
 * 语义：每个分界点是**上一段结束 / 下一段开始**的时刻。
 * 因此 2 个分界点 = 3 段（开头到第一个分界、中间、最后一个分界到结束）。
 * 这样教师只需要在「换动作」时按一下按钮，不必事先想好一共几段。
 *
 * 没有任何分界点时按默认段数均分，并标 auto=true——
 * 页面会显示「按时间均分」，不假装这是教师确认过的分段。
 */
export function buildSegments(
  boundaries: readonly SegmentBoundary[],
  durationMs: number,
  defaultParts = 4
): RoutineSegment[] {
  const total = Math.max(1, Math.round(durationMs));

  // 只保留落在 (0, total) 开区间内的分界点，去重后排序
  const cuts: SegmentBoundary[] = [];
  for (const b of [...boundaries].sort((a, b2) => a.t - b2.t)) {
    const t = Math.round(b.t);
    if (t <= 0 || t >= total) continue;
    if (cuts.length > 0 && cuts[cuts.length - 1].t === t) continue;
    cuts.push({ t, name: b.name });
  }

  if (cuts.length === 0) {
    const n = Math.max(1, defaultParts);
    return Array.from({ length: n }, (_, i) => ({
      name: `第 ${i + 1} 段`,
      startMs: Math.round((total * i) / n),
      endMs: Math.round((total * (i + 1)) / n),
      auto: true,
    }));
  }

  const edges = [0, ...cuts.map((c) => c.t), total];
  const out: RoutineSegment[] = [];

  for (let i = 0; i < edges.length - 1; i += 1) {
    // 第 i 段的起点是 cuts[i-1]，名字取该分界点上的名字
    const name = i === 0 ? undefined : cuts[i - 1]?.name;
    out.push({
      name: name && name.length > 0 ? name : `第 ${i + 1} 段`,
      startMs: edges[i],
      endMs: edges[i + 1],
      auto: false,
    });
  }

  return out;
}

/* ─────────────────────────── 内部 ─────────────────────────── */

function quantize(v: number, scale: number, limit: number): number {
  const raw = Math.round((Number.isFinite(v) ? v : 0) * scale);
  return raw > limit ? limit : raw < -limit ? -limit : raw;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}
