/**
 * 从关键点帧到特征序列的统一管线。
 *
 * 模板与学生**必须走同一条管线**，否则两边的角度口径不一致，
 * 分数会系统性偏移。这个文件就是那个唯一入口。
 */

import { extractFeatures } from "./features";
import type { NormFrame } from "./resample";
import { resampleNormFrames } from "./resample";
import { SCORE_SAMPLE_FPS } from "./config";
import type { FrameFeatures } from "./types";

/**
 * 把不等间隔的归一化帧转成等间隔特征序列。
 *
 * @param frames 归一化帧，按 t 递增
 * @param fps 目标频率，默认评分频率 6Hz
 */
export function buildFeatureSequence(
  frames: readonly NormFrame[],
  fps: number = SCORE_SAMPLE_FPS
): FrameFeatures[] {
  const resampled = resampleNormFrames(frames, fps);
  return resampled.map((f) => extractFeatures(f.pts, f.t));
}

/** 序列中可用帧的比例 */
export function validFrameRatioOf(seq: readonly FrameFeatures[]): number {
  if (seq.length === 0) return 0;
  let n = 0;
  for (const f of seq) if (f.validJoints >= 4) n += 1;
  return n / seq.length;
}
