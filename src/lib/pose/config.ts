/**
 * 姿态识别模块的运行时配置。
 *
 * 这个文件**必须保持零依赖**：服务端组件、Route Handler、脚本都会 import 它。
 * 一旦这里 import 了 runtime.ts，@mediapipe/tasks-vision 就会被拖进服务端依赖图。
 *
 * Next.js 只会把 NEXT_PUBLIC_* 前缀的变量内联进浏览器包，
 * 所以这里全部用 NEXT_PUBLIC_（不是 Vite 的 VITE_）。
 */

const rawBase = (process.env.NEXT_PUBLIC_POSE_ASSET_BASE_URL ?? "").trim();

/** 资源根地址。空字符串 = 同源，即 /pose */
export const POSE_ASSET_BASE_URL = rawBase.replace(/\/+$/, "");

/** 资源版本号，必须与 @mediapipe/tasks-vision 的 npm 版本严格一致 */
export const POSE_ASSET_VERSION =
  (process.env.NEXT_PUBLIC_POSE_ASSET_VERSION ?? "").trim() || "1.1.1";

export const POSE_MODEL: "lite" | "full" =
  (process.env.NEXT_PUBLIC_POSE_MODEL ?? "").trim() === "full" ? "full" : "lite";

/** 首选 delegate。GPU 初始化失败会自动回退 CPU，这里只是起点 */
export const POSE_PREFERRED_DELEGATE: "GPU" | "CPU" =
  (process.env.NEXT_PUBLIC_POSE_DELEGATE ?? "").trim().toUpperCase() === "CPU"
    ? "CPU"
    : "GPU";

/** 目标推理帧率。超过这个帧率的视频帧直接跳过，不做推理 */
export const POSE_INFER_FPS = clampInt(
  Number(process.env.NEXT_PUBLIC_POSE_INFER_FPS),
  5,
  30,
  15
);

/**
 * 模板录制采样率（Hz）。
 * 评分只用 6Hz，但模板同时是学生看到的「标准动作」：10Hz 回放肉眼可见地一顿一顿。
 * 30Hz 下 3 分钟约 900KB，仍远小于 8MB 上限；实际帧率受教师设备推理速度限制，
 * 以时间戳反算的实测值为准，回放端再做插值补到屏幕刷新率。
 */
export const POSE_RECORD_FPS = 30;

/** 关键点可见性阈值：低于此值的点视为不可信 */
export const POSE_VISIBILITY_THRESHOLD = 0.5;

/** 评分用的重采样频率（Hz）。DTW 的输入长度由它决定 */
export const SCORE_SAMPLE_FPS = 6;

/** 评分规则版本。规则一改必须同步改这里，历史记录才能区分口径 */
export const SCORING_VERSION = "exp-v1";

/** 试验性标注文案，页面必须原样展示 */
export const EXPERIMENTAL_NOTICE =
  "试验性评分：用于训练参考，不作为国家学生体质健康标准成绩，也不作为课程考核依据。";

/** wasm 运行时目录，末尾不带斜杠 */
export function wasmBaseUrl(): string {
  return `${POSE_ASSET_BASE_URL}/pose/v${POSE_ASSET_VERSION}/wasm`;
}

/** 模型文件地址 */
export function modelUrl(model: "lite" | "full" = POSE_MODEL): string {
  return `${POSE_ASSET_BASE_URL}/pose/v${POSE_ASSET_VERSION}/models/pose_landmarker_${model}.task`;
}

function clampInt(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  const n = Math.round(v);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}
