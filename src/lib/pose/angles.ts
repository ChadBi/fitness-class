/**
 * 关节角度计算。
 *
 * 8 个关节的选择与权重沿用原 AIPE 系统的定义（下肢权重高于上肢），
 * 这样新系统的分数口径能和教师已有的经验对上，也便于解释「为什么膝关节扣分更多」。
 */

import { LM } from "./landmarks";
import type { NormLandmarks, Point2 } from "./normalize";
import { POSE_VISIBILITY_THRESHOLD } from "./config";
import type { JointAngles, JointName } from "./types";

export interface JointDef {
  joint: JointName;
  /** 三个关键点索引：[起点, 顶点, 终点]，角度在顶点处测量 */
  points: readonly [number, number, number];
  /** 加权总分用的权重（下肢 1.3–1.5 > 上肢 1.0–1.2） */
  weight: number;
  group: "lower" | "upper";
  /** 中文名，用于反馈文案 */
  label: string;
  /** 左右成对时的对侧关节，用于对称性计算 */
  pair?: JointName;
}

export const JOINT_DEFS: readonly JointDef[] = [
  {
    joint: "left_knee",
    points: [LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE],
    weight: 1.5,
    group: "lower",
    label: "左膝",
    pair: "right_knee",
  },
  {
    joint: "right_knee",
    points: [LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
    weight: 1.5,
    group: "lower",
    label: "右膝",
    pair: "left_knee",
  },
  {
    joint: "left_hip",
    points: [LM.LEFT_SHOULDER, LM.LEFT_HIP, LM.LEFT_KNEE],
    weight: 1.3,
    group: "lower",
    label: "左髋",
    pair: "right_hip",
  },
  {
    joint: "right_hip",
    points: [LM.RIGHT_SHOULDER, LM.RIGHT_HIP, LM.RIGHT_KNEE],
    weight: 1.3,
    group: "lower",
    label: "右髋",
    pair: "left_hip",
  },
  {
    joint: "left_shoulder",
    points: [LM.LEFT_HIP, LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
    weight: 1.2,
    group: "upper",
    label: "左肩",
    pair: "right_shoulder",
  },
  {
    joint: "right_shoulder",
    points: [LM.RIGHT_HIP, LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
    weight: 1.2,
    group: "upper",
    label: "右肩",
    pair: "left_shoulder",
  },
  {
    joint: "left_elbow",
    points: [LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST],
    weight: 1.0,
    group: "upper",
    label: "左肘",
    pair: "right_elbow",
  },
  {
    joint: "right_elbow",
    points: [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
    weight: 1.0,
    group: "upper",
    label: "右肘",
    pair: "left_elbow",
  },
];

/** 关节名 → 定义，便于 O(1) 查表 */
export const JOINT_MAP: Record<JointName, JointDef> = Object.fromEntries(
  JOINT_DEFS.map((d) => [d.joint, d])
) as Record<JointName, JointDef>;

export const JOINT_NAMES: readonly JointName[] = JOINT_DEFS.map((d) => d.joint);

/** 权重总和，避免每次算加权平均都 reduce */
export const JOINT_WEIGHT_SUM = JOINT_DEFS.reduce((s, d) => s + d.weight, 0);

/**
 * 三点夹角，返回 0–180 度。
 *
 * 传入的必须是**各向同性**坐标（x 已乘过宽高比），否则角度会被拉伸。
 */
export function angleDeg(a: Point2, b: Point2, c: Point2): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;

  const magBa = Math.hypot(bax, bay);
  const magBc = Math.hypot(bcx, bcy);
  if (magBa < 1e-6 || magBc < 1e-6) return 0;

  const cos = (bax * bcx + bay * bcy) / (magBa * magBc);
  // 浮点误差会让 cos 略微越界，acos 会返回 NaN
  const clamped = cos > 1 ? 1 : cos < -1 ? -1 : cos;
  return (Math.acos(clamped) * 180) / Math.PI;
}

/**
 * 计算一帧的全部可用关节角。
 *
 * 三个关键点任一可见性低于阈值，这个关节在这一帧就被丢弃——
 * 宁可少一个关节参与评分，也不要拿糊掉的点算出假角度。
 */
export function computeJointAngles(
  pts: NormLandmarks | null,
  threshold: number = POSE_VISIBILITY_THRESHOLD
): JointAngles {
  const out: JointAngles = {};
  if (!pts) return out;

  for (const def of JOINT_DEFS) {
    const [ia, ib, ic] = def.points;
    const a = pts[ia];
    const b = pts[ib];
    const c = pts[ic];
    if (!a || !b || !c) continue;
    if (a.v < threshold || b.v < threshold || c.v < threshold) continue;
    out[def.joint] = angleDeg(a, b, c);
  }
  return out;
}

/**
 * 躯干相对竖直方向的倾角（度）。
 *
 * 用肩中点指向髋中点的向量与竖直方向的夹角衡量身体是否歪斜。
 * 归一化后髋中点在原点，所以肩中点的方向就是躯干方向。
 */
export function torsoTiltDeg(pts: NormLandmarks | null): number {
  if (!pts) return 0;
  const ls = pts[LM.LEFT_SHOULDER];
  const rs = pts[LM.RIGHT_SHOULDER];
  const lh = pts[LM.LEFT_HIP];
  const rh = pts[LM.RIGHT_HIP];
  if (!ls || !rs || !lh || !rh) return 0;

  const sx = (ls.x + rs.x) / 2;
  const sy = (ls.y + rs.y) / 2;
  const hx = (lh.x + rh.x) / 2;
  const hy = (lh.y + rh.y) / 2;

  // 归一化后肩在髋上方，dy 为负；竖直向上是 (0,-1)
  const dx = sx - hx;
  const dy = sy - hy;
  if (Math.hypot(dx, dy) < 1e-6) return 0;

  const cos = -dy / Math.hypot(dx, dy);
  const clamped = cos > 1 ? 1 : cos < -1 ? -1 : cos;
  return (Math.acos(clamped) * 180) / Math.PI;
}
