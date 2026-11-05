/**
 * MediaPipe Pose Landmarker 的 33 个关键点定义与骨架连线。
 *
 * 索引顺序是 MediaPipe 官方固定顺序，不可改动——
 * 模板数据、评分特征、骨骼绘制全部依赖它。
 */

/** 33 个关键点的索引常量，避免代码里出现裸数字 */
export const LM = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

/** 关键点总数 */
export const LANDMARK_COUNT = 33;

/** 中文名，仅用于调试面板与文档 */
export const LANDMARK_NAMES: readonly string[] = [
  "鼻",
  "左眼内角",
  "左眼",
  "左眼外角",
  "右眼内角",
  "右眼",
  "右眼外角",
  "左耳",
  "右耳",
  "左嘴角",
  "右嘴角",
  "左肩",
  "右肩",
  "左肘",
  "右肘",
  "左腕",
  "右腕",
  "左小指",
  "右小指",
  "左食指",
  "右食指",
  "左拇指",
  "右拇指",
  "左髋",
  "右髋",
  "左膝",
  "右膝",
  "左踝",
  "右踝",
  "左脚跟",
  "右脚跟",
  "左脚尖",
  "右脚尖",
];

/**
 * 骨架连线。
 * 与 MediaPipe 官方 POSE_CONNECTIONS 一致，但我们自己定义一份，
 * 这样绘制逻辑不依赖 SDK 的静态成员，纯 TS 层也能单测。
 */
export const POSE_CONNECTIONS: readonly (readonly [number, number])[] = [
  // 面部
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 7],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 8],
  [9, 10],
  // 上肢
  [11, 12],
  [11, 13],
  [13, 15],
  [15, 17],
  [15, 19],
  [15, 21],
  [17, 19],
  [12, 14],
  [14, 16],
  [16, 18],
  [16, 20],
  [16, 22],
  [18, 20],
  // 躯干
  [11, 23],
  [12, 24],
  [23, 24],
  // 下肢
  [23, 25],
  [24, 26],
  [25, 27],
  [26, 28],
  [27, 29],
  [28, 30],
  [29, 31],
  [30, 32],
  [27, 31],
  [28, 32],
];

/** 面部连线单独分组：置信度普遍偏低，绘制时用更淡的颜色 */
export const FACE_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 7],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 8],
  [9, 10],
];
