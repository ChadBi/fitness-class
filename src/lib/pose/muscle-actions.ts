/**
 * 肌肉动作规则字典（试验性）。
 *
 * 定位：这是「目标肌肉 → 该做什么动作 → 怎么判定」的纯规则层。
 *  - 不依赖 DOM / React / 摄像头，可在 Node 里直接单测；
 *  - 所有客观数值由 FrameFeatures 里的关节角计算，AI 不参与判分；
 *  - 与国标评分引擎完全隔离，分数只作课堂互动反馈。
 *
 * 角度口径沿用 angles.ts：0–180 度。肩角由 [髋, 肩, 肘] 三点测得——
 * 手臂自然下垂时约 0°，侧平举约 90°，举过头顶接近 180°。
 * 肘角由 [肩, 肘, 腕] 测得——伸直约 180°，完全屈曲约 30°。
 */
import type { JointHighlight } from "./draw";
import type { FrameFeatures, JointName } from "./types";

export interface ActionCondition {
  key: string;
  label: string;
  /** 参与这一条判定的关节，用于在骨架上标色 */
  joints: JointName[];
  /** 从一帧特征里取出实测值；返回 null 表示关节不可信 */
  measure: (f: FrameFeatures) => number | null;
  /** 合格区间（含端点） */
  min: number;
  max: number;
  /** 超出区间多少度扣到 0 分 */
  tolerance: number;
  weight: number;
  /** 数值显示单位 */
  unit: string;
  /** 高于 max 时的提示；低于 min 时自动取反 */
  hint: string;
}

export interface MuscleAction {
  id: string;
  /** 解剖模型里用来匹配的英文概念关键词 */
  keyword: string;
  label: string;
  cue: string;
  conditions: ActionCondition[];
}

export interface ConditionResult {
  key: string;
  label: string;
  value: number | null;
  target: string;
  ok: boolean;
  score: number;
  delta: number;
  hint: string;
  unit: string;
}

export interface MuscleEvaluation {
  /** 0–100，加权平均 */
  score: number;
  /** score >= 75 且所有指标都测到了 */
  hit: boolean;
  checks: ConditionResult[];
  /** 直接喂给 PoseStage 的骨架高亮 */
  highlight: JointHighlight;
  /** 给大屏的一句话反馈，全部由实测数值触发 */
  message: string;
}

function avg(angles: FrameFeatures["angles"], keys: readonly JointName[]): number | null {
  const vals = keys.map((k) => angles[k]).filter((v): v is number => typeof v === "number");
  if (vals.length === 0) return null;
  return vals.reduce((s, v) => s + v, 0) / vals.length;
}

function check(
  key: string,
  label: string,
  joints: JointName[],
  measure: (f: FrameFeatures) => number | null,
  min: number,
  max: number,
  tolerance: number,
  weight: number,
  unit: string,
  hint: string
): ActionCondition {
  return { key, label, joints, measure, min, max, tolerance, weight, unit, hint };
}

export const MUSCLE_ACTIONS: readonly MuscleAction[] = [
  {
    id: "deltoid-lateral-raise",
    keyword: "deltoid",
    label: "三角肌 · 侧平举",
    cue: "双臂侧平举至肩高，手臂微直，身体不要晃",
    conditions: [
      check("shoulder", "肩外展", ["left_shoulder", "right_shoulder"], (f) => avg(f.angles, ["left_shoulder", "right_shoulder"]), 75, 115, 25, 2, "°", "抬得不够或过高"),
      check("elbow", "手臂伸直", ["left_elbow", "right_elbow"], (f) => avg(f.angles, ["left_elbow", "right_elbow"]), 150, 180, 25, 1, "°", "手肘要伸直"),
      check("asym", "左右对称", ["left_shoulder", "right_shoulder"], (f) => f.asym.shoulder ?? null, 0, 15, 10, 1, "°", "两侧高度不一致"),
      check("torso", "身体直立", [], (f) => f.torsoTilt, 0, 15, 10, 1, "°", "身体不要倾斜"),
    ],
  },
  {
    id: "biceps-curl",
    keyword: "biceps brachii",
    label: "肱二头肌 · 弯举",
    cue: "上臂贴身体，屈肘把前臂抬起来",
    conditions: [
      check("elbow", "屈肘", ["left_elbow", "right_elbow"], (f) => avg(f.angles, ["left_elbow", "right_elbow"]), 35, 85, 25, 2, "°", "再用力屈肘"),
      check("shoulder", "上臂贴身", ["left_shoulder", "right_shoulder"], (f) => avg(f.angles, ["left_shoulder", "right_shoulder"]), 0, 40, 20, 1, "°", "上臂不要抬起"),
      check("asym", "左右同步", ["left_elbow", "right_elbow"], (f) => f.asym.elbow ?? null, 0, 18, 10, 1, "°", "两侧屈肘幅度不同"),
      check("torso", "身体直立", [], (f) => f.torsoTilt, 0, 15, 10, 1, "°", "身体不要借力晃动"),
    ],
  },
  {
    id: "pectoralis-expansion",
    keyword: "pectoralis major",
    label: "胸大肌 · 扩胸",
    cue: "双臂打开到胸前，手肘微屈，左右对称",
    conditions: [
      check("shoulder", "肩打开", ["left_shoulder", "right_shoulder"], (f) => avg(f.angles, ["left_shoulder", "right_shoulder"]), 60, 110, 25, 2, "°", "把手臂打开到胸前"),
      check("elbow", "手肘微屈", ["left_elbow", "right_elbow"], (f) => avg(f.angles, ["left_elbow", "right_elbow"]), 80, 140, 25, 1, "°", "手肘保持微屈"),
      check("asym", "左右对称", ["left_shoulder", "right_shoulder"], (f) => f.asym.shoulder ?? null, 0, 18, 10, 1, "°", "两侧打开幅度不同"),
    ],
  },
  {
    id: "quadriceps-squat",
    keyword: "quadriceps",
    label: "股四头肌 · 深蹲",
    cue: "屈髋屈膝下蹲，膝盖方向一致，上身不要过度前倾",
    conditions: [
      check("knee", "下蹲深度", ["left_knee", "right_knee"], (f) => avg(f.angles, ["left_knee", "right_knee"]), 70, 120, 25, 2, "°", "蹲得不够深或过深"),
      check("hip", "屈髋", ["left_hip", "right_hip"], (f) => avg(f.angles, ["left_hip", "right_hip"]), 70, 130, 25, 1, "°", "屈髋角度不足"),
      check("asym", "双膝对称", ["left_knee", "right_knee"], (f) => f.asym.knee ?? null, 0, 15, 10, 1, "°", "膝盖内扣或两侧不一致"),
      check("torso", "上身稳定", [], (f) => f.torsoTilt, 0, 25, 12, 0.5, "°", "上身前倾过多"),
    ],
  },
];

export function actionForKeyword(keyword: string): MuscleAction | null {
  const q = keyword.toLowerCase();
  return MUSCLE_ACTIONS.find((a) => q.includes(a.keyword)) ?? null;
}

function scoreCondition(c: ActionCondition, value: number | null): ConditionResult {
  const target = c.min === 0 && c.max < 180 ? `≤${c.max}${c.unit}` : `${c.min}–${c.max}${c.unit}`;
  if (value == null) {
    return {
      key: c.key, label: c.label, value: null, target, ok: false, score: 0,
      delta: 0, hint: "关节未被识别", unit: c.unit,
    };
  }
  const delta = value < c.min ? c.min - value : value > c.max ? value - c.max : 0;
  const score = delta <= 0 ? 100 : Math.max(0, Math.round(100 - (delta / c.tolerance) * 100));
  return {
    key: c.key, label: c.label, value, target, ok: delta === 0, score,
    delta, hint: delta === 0 ? "" : c.hint, unit: c.unit,
  };
}

/** 用一帧特征评估动作；返回可直连 UI 的结果 */
export function evaluateMuscleAction(action: MuscleAction, features: FrameFeatures): MuscleEvaluation {
  const checks = action.conditions.map((c) => scoreCondition(c, c.measure(features)));
  const totalWeight = action.conditions.reduce((s, c) => s + c.weight, 0);
  // 可信关节太少时不猜分数：躯干倾角即使有值也不足以判定动作
  const enoughJoints = features.validJoints >= 4;
  const score = enoughJoints
    ? Math.round(
        checks.reduce((s, r, i) => s + r.score * action.conditions[i]!.weight, 0) / totalWeight
      )
    : 0;
  const measuredAll = enoughJoints && checks.every((r) => r.value != null);
  const hit = measuredAll && score >= 75;

  const highlight: JointHighlight = {};
  action.conditions.forEach((c, i) => {
    const r = checks[i]!;
    const level = r.value == null || r.score < 40 ? "bad" : r.score < 75 ? "warn" : null;
    if (!level) return;
    for (const j of c.joints) {
      if (highlight[j] === "bad") continue;
      highlight[j] = level;
    }
  });

  const worst = checks
    .filter((r) => !r.ok && r.value != null)
    .sort((a, b) => b.delta - a.delta)[0];
  const message = hit
    ? `动作到位：${action.label}`
    : worst
      ? `${worst.label} ${worst.value?.toFixed(0)}${worst.unit}，目标 ${worst.target}，${worst.hint}`
      : "先站到摄像头前，让全身进入画面";

  return { score, hit, checks, highlight, message };
}
