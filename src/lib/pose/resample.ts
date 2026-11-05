/**
 * 按时间重采样。
 *
 * 为什么必须按时间而不是按帧：
 *   同一个套路，高性能笔记本能跑 25fps、教室旧平板只有 8fps。
 *   如果评分按帧下标对齐，慢设备录到的帧数天然少一半，
 *   DTW 会把它当成「动作做得更少」而系统性扣分。
 *   以毫秒为轴重采样到固定频率，帧率差异就被彻底消除。
 */

import type { NormLandmarks } from "./normalize";

/** 带时间戳的归一化帧 */
export interface NormFrame {
  t: number;
  pts: NormLandmarks | null;
}

/**
 * 超过这个间隔就认为「人跟丢了」，不插值，直接留空。
 * 设成 600ms 是因为低端设备可能只有 5fps（间隔 200ms），
 * 那种情况必须插值补帧，而不是判为丢失。
 */
const DEFAULT_MAX_GAP_MS = 600;

/**
 * 把不等间隔的帧序列重采样成等间隔。
 *
 * @param frames 输入帧，必须按 t 递增
 * @param targetFps 目标频率（评分用 6Hz）
 * @param maxGapMs 超过此间隔视为丢失，不插值
 */
export function resampleNormFrames(
  frames: readonly NormFrame[],
  targetFps: number,
  maxGapMs: number = DEFAULT_MAX_GAP_MS
): NormFrame[] {
  if (frames.length === 0) return [];
  if (frames.length === 1) return [{ t: frames[0].t, pts: frames[0].pts }];

  const fps = targetFps > 0 ? targetFps : 6;
  const step = 1000 / fps;
  const start = frames[0].t;
  const end = frames[frames.length - 1].t;
  const span = end - start;

  // 单帧时长不足一个采样间隔时，至少产出一帧，避免返回空数组
  const count = Math.max(1, Math.floor(span / step) + 1);

  const out: NormFrame[] = new Array(count);
  let cursor = 0;

  for (let k = 0; k < count; k += 1) {
    const t = start + k * step;

    // 游标只前进不后退：输入有序，整体复杂度 O(n + m)
    while (cursor < frames.length - 1 && frames[cursor + 1].t <= t) {
      cursor += 1;
    }

    const a = frames[cursor];
    const b = cursor + 1 < frames.length ? frames[cursor + 1] : null;

    if (!b) {
      out[k] = { t, pts: a.pts };
      continue;
    }

    const gap = b.t - a.t;
    if (gap > maxGapMs) {
      // 中间有一段真实丢失，不要跨过去插值，否则会造出不存在的动作
      out[k] = { t, pts: null };
      continue;
    }

    if (!a.pts || !b.pts) {
      // 有一端为空：取更近的那一端，但只有它确实带数据时才用
      const near = t - a.t <= b.t - t ? a : b;
      out[k] = { t, pts: near.pts };
      continue;
    }

    const ratio = gap > 0 ? (t - a.t) / gap : 0;
    out[k] = { t, pts: lerpLandmarks(a.pts, b.pts, ratio) };
  }

  return out;
}

/** 逐点线性插值；可见性取两端较小值，宁可保守 */
function lerpLandmarks(a: NormLandmarks, b: NormLandmarks, ratio: number): NormLandmarks {
  const r = ratio < 0 ? 0 : ratio > 1 ? 1 : ratio;
  const n = Math.min(a.length, b.length);
  const out: NormLandmarks = new Array(n);

  for (let i = 0; i < n; i += 1) {
    const pa = a[i];
    const pb = b[i];
    out[i] = {
      x: pa.x + (pb.x - pa.x) * r,
      y: pa.y + (pb.y - pa.y) * r,
      v: Math.min(pa.v, pb.v),
    };
  }
  return out;
}
