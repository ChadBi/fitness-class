/**
 * 体感跟练的会话统计（纯函数，无 DOM 依赖）。
 *
 * 为什么要单独一层：
 *  - 单帧分数会抖动，「达标」徽标和提示音不能每帧响一次；
 *  - 逐帧广告式地把原始分显示给学生，会让 60 分和 75 分看起来差很多，
 *    实际上只是这一帧手抖了一下。用滑动平均显示更稳定；
 *  - 这些都是客观统计，必须由确定性代码算，不能交给 AI。
 */

export interface ScoreSample {
  score: number;
  hit: boolean;
  t: number;
}

export interface MuscleSessionState {
  /** 最近若干帧样本（有时间顺序） */
  samples: ScoreSample[];
  /** 滑动平均分 */
  avg: number;
  /** 本轮最高瞬时分 */
  best: number;
  /** 连续达标帧数 */
  streak: number;
  /** 本轮最长连续达标帧数 */
  longestStreak: number;
  /** 连续达标次数（每达到稳定阈值记一次） */
  hitCount: number;
  /** 连续多少帧达标才算「稳定命中」 */
  stableHit: boolean;
  /** 已采样帧数 */
  frames: number;
}

export interface SessionOptions {
  /** 滑动平均窗口，默认 12 帧（约 1.5 秒 @8Hz） */
  window?: number;
  /** 稳定命中所需连续帧数，默认 3 帧 */
  stableFrames?: number;
}

export function emptySession(): MuscleSessionState {
  return {
    samples: [],
    avg: 0,
    best: 0,
    streak: 0,
    longestStreak: 0,
    hitCount: 0,
    stableHit: false,
    frames: 0,
  };
}

/** 加入一帧样本，返回新的会话状态（不修改入参） */
export function pushSample(
  state: MuscleSessionState,
  sample: ScoreSample,
  opts: SessionOptions = {}
): MuscleSessionState {
  const window = Math.max(1, opts.window ?? 12);
  const stableFrames = Math.max(1, opts.stableFrames ?? 3);

  const samples = [...state.samples, sample].slice(-window);
  const sum = samples.reduce((s, x) => s + x.score, 0);
  const avg = Math.round(sum / samples.length);
  const streak = sample.hit ? state.streak + 1 : 0;

  return {
    samples,
    avg,
    best: Math.max(state.best, sample.score),
    streak,
    longestStreak: Math.max(state.longestStreak, streak),
    // streak 恰好等于阈值时记一次，避免稳定命中后每帧都加一
    hitCount: state.hitCount + (streak === stableFrames ? 1 : 0),
    stableHit: streak >= stableFrames,
    frames: state.frames + 1,
  };
}

/** 一句话小结，所有数字都来自会话统计 */
export function sessionSummary(s: MuscleSessionState): string {
  if (s.frames === 0) return "尚未开始采样";
  return `${s.frames} 帧 · 平均 ${s.avg} 分 · 最高 ${s.best} 分 · 达标 ${s.hitCount} 次`;
}
