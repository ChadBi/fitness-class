/**
 * 实时比对与提示。
 *
 * 与最终评分刻意分开：
 *  - 实时只看**当前帧**与模板同一时刻的差异，用于即时纠正；
 *  - 最终评分走 DTW 时序对齐，衡量整段的姿态、幅度、协调、完整与节奏。
 *
 * 为什么不实时跑 DTW：DTW 没有增量形式，在线近似会漂移，
 * 而且 15fps 下每帧回溯的代价不划算。实时给「这一刻哪里不对」，
 * 结束给「整段怎么样」，职责清晰，也不会自相矛盾。
 */

import { JOINT_MAP } from "./angles";
import type { FrameFeatures, JointName, RoutineSegment } from "./types";

/** 实时提示的触发阈值（度）。比总结反馈的 15° 高一些，避免抖动刷屏 */
export const LIVE_THRESHOLD = 18;

export interface LiveHint {
  joint: JointName;
  /** 学生 − 模板，负 = 学生角度更小 */
  delta: number;
  text: string;
  level: "warn" | "bad";
}

/**
 * 取模板在指定时刻的特征帧（按时间线性定位）。
 *
 * 这是「按时间推算」而不是「动作识别」：页面必须如实说明，
 * 不能让学生以为系统认出了他在做哪个动作。
 */
export function frameAt(
  seq: readonly FrameFeatures[],
  tMs: number
): FrameFeatures | null {
  if (seq.length === 0) return null;
  if (seq.length === 1) return seq[0];

  const step = seq[1].t - seq[0].t;
  if (!(step > 0)) return seq[0];

  const idx = Math.round((tMs - seq[0].t) / step);
  if (idx < 0) return seq[0];
  if (idx >= seq.length) return seq[seq.length - 1];
  return seq[idx];
}

/** 当前时刻落在哪个段落 */
export function segmentAt(
  segments: readonly RoutineSegment[],
  tMs: number
): RoutineSegment | null {
  for (const s of segments) {
    if (tMs >= s.startMs && tMs < s.endMs) return s;
  }
  return segments.length > 0 ? segments[segments.length - 1] : null;
}

/**
 * 比较一帧，返回最严重的几条偏差。
 *
 * 只报超过阈值的关节，最多 3 条——实时画面旁边放 8 条提示没人看得完。
 */
export function compareFrame(
  student: FrameFeatures,
  template: FrameFeatures,
  threshold: number = LIVE_THRESHOLD,
  limit = 3
): LiveHint[] {
  const diffs: { joint: JointName; delta: number }[] = [];

  for (const [joint, def] of Object.entries(JOINT_MAP)) {
    const s = student.angles[joint as JointName];
    const t = template.angles[joint as JointName];
    if (s === undefined || t === undefined) continue;
    const delta = s - t;
    if (Math.abs(delta) >= threshold) diffs.push({ joint: joint as JointName, delta });
  }

  diffs.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return diffs.slice(0, limit).map((d) => ({
    joint: d.joint,
    delta: d.delta,
    text: liveText(d.joint, d.delta, JOINT_MAP[d.joint].label),
    level: Math.abs(d.delta) >= threshold * 1.8 ? "bad" : "warn",
  }));
}

function liveText(joint: JointName, delta: number, label: string): string {
  const deg = Math.round(Math.abs(delta));
  const under = delta < 0;

  switch (joint) {
    case "left_elbow":
    case "right_elbow":
      return under ? `${label}抬起不足 ${deg}°` : `${label}弯曲过多 ${deg}°`;
    case "left_knee":
    case "right_knee":
      return under ? `${label}伸展不足 ${deg}°` : `${label}弯曲过多 ${deg}°`;
    case "left_shoulder":
    case "right_shoulder":
      return under ? `${label}抬起不够 ${deg}°` : `${label}外展过多 ${deg}°`;
    case "left_hip":
    case "right_hip":
      return under ? `${label}打开不足 ${deg}°` : `${label}打开过多 ${deg}°`;
    default:
      return `${label}偏差 ${deg}°`;
  }
}

/** 毫秒 → m:ss */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
