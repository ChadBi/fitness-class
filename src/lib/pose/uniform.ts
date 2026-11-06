/**
 * 把「采样时刻不均匀」的关键点帧重采样成等间隔网格。
 *
 * 为什么必须做：
 *   模板每帧固定 166 字节，只存坐标、不存时间戳，回放按「第 i 帧 = i / 平均帧率」均匀铺开。
 *   而录制时推理速度是抖的：同一段录像里可能既有 20ms 间隔，也有 800ms 的长间隔。
 *   直接按抽到的帧存，长间隔会被压扁、密集段会被拉长——
 *   表现为骨架在某些段落抢跑、某些段落拖后（实测 18.3fps 的录制，开头一段明显超前）。
 *
 * 做法：按真实时间轴重新采样到固定 fps，关键点线性插值。
 *   这样「帧序号 × 1/fps」在构造上就等于真实时间，抖动被彻底消除。
 *   间隔超过 maxGapMs 视为丢失，留空帧，不凭空补动作（与评分重采样口径一致）。
 */

import type { Landmark, PoseFrame, PoseLandmarks } from "./types";

/** 录制抖动重采样允许跨越的最大间隔 */
const MAX_GAP_MS = 260;
const MIN_FPS = 8;
const MAX_FPS = 30;

export interface UniformResult {
  frames: PoseFrame[];
  /** 网格频率（Hz），与 frames 严格对应 */
  fps: number;
  /** 网格总时长（ms） */
  durationMs: number;
  /** 原始采样帧的真实平均频率，仅用于日志/排查 */
  rawFps: number;
}

/** 相邻样本间隔的中位数（毫秒）。只用带关键点的样本，避免空帧把间隔拉大 */
function medianInterval(frames: readonly PoseFrame[]): number {
  const gaps: number[] = [];
  let prev = -1;
  for (const f of frames) {
    if (!f.landmarks) continue;
    if (prev >= 0 && f.t > prev) gaps.push(f.t - prev);
    prev = f.t;
  }
  if (gaps.length === 0) return 1000 / 15;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

export function resampleToUniform(frames: readonly PoseFrame[]): UniformResult {
  if (frames.length === 0) return { frames: [], fps: 15, durationMs: 0, rawFps: 0 };

  const first = frames[0].t;
  const last = frames[frames.length - 1].t;
  const span = Math.max(0, last - first);
  const rawFps = span > 0 ? ((frames.length - 1) / span) * 1000 : frames.length;

  const med = medianInterval(frames);
  // 取中位间隔对应的频率并夹到 [8, 30]；保留一位小数，网格时长与真实时长误差 < 0.1%
  const fps = Math.max(MIN_FPS, Math.min(MAX_FPS, Math.round((1000 / Math.max(med, 1)) * 10) / 10));
  const step = 1000 / fps;
  const count = Math.max(2, Math.floor(span / step) + 1);

  const out: PoseFrame[] = new Array(count);
  let cursor = 0;
  for (let k = 0; k < count; k += 1) {
    const t = k * step;
    while (cursor < frames.length - 1 && frames[cursor + 1].t - first <= t) cursor += 1;
    const a = frames[cursor];
    const b = cursor + 1 < frames.length ? frames[cursor + 1] : null;
    const ta = a.t - first;
    const tb = b ? b.t - first : ta;

    if (!b || tb - ta > MAX_GAP_MS) {
      // 尾部或长间隔：只在离样本足够近时沿用最近帧
      out[k] = { t, landmarks: t - ta <= MAX_GAP_MS ? a.landmarks : null };
      continue;
    }
    if (!a.landmarks || !b.landmarks) {
      out[k] = { t, landmarks: null };
      continue;
    }
    const r = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    out[k] = { t, landmarks: lerpLandmarks(a.landmarks, b.landmarks, r) };
  }

  return { frames: out, fps, durationMs: Math.round((out.length - 1) * step), rawFps: Math.round(rawFps * 10) / 10 };
}

function lerpLandmarks(a: PoseLandmarks, b: PoseLandmarks, r: number): PoseLandmarks {
  const n = Math.min(a.length, b.length);
  const out: PoseLandmarks = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const pa = a[i] as Landmark | undefined;
    const pb = b[i] as Landmark | undefined;
    if (!pa || !pb) {
      out[i] = (pa ?? pb ?? { x: 0, y: 0, z: 0, visibility: 0 }) as Landmark;
      continue;
    }
    out[i] = {
      x: pa.x + (pb.x - pa.x) * r,
      y: pa.y + (pb.y - pa.y) * r,
      z: pa.z + (pb.z - pa.z) * r,
      // 可见性取两端较小值：宁可在过渡处保守一点
      visibility: Math.min(pa.visibility, pb.visibility),
    };
  }
  return out;
}
