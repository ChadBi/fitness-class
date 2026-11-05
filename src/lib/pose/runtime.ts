/**
 * MediaPipe Pose Landmarker 的浏览器端加载器。
 *
 * 三条硬约束：
 *  1. **只在浏览器里跑**。这个文件禁止被任何 Server Component 引用，
 *     否则 wasm 会被打进服务端依赖图。需要配置常量的服务端代码请 import `./config`。
 *  2. **只初始化一次**。模型 5.5MB、wasm 13MB，重复初始化会重复下载并占两份内存。
 *     用模块级 Promise 缓存，React StrictMode 双挂载也只加载一次。
 *  3. **GPU 失败自动回退 CPU**。GPU delegate 在部分集显/远程桌面上会初始化失败，
 *     回退后只是慢一些，功能不受影响。
 */

import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  POSE_PREFERRED_DELEGATE,
  POSE_MODEL,
  modelUrl,
  wasmBaseUrl,
} from "./config";
import type { PoseLandmarks } from "./types";

export type LoadStage = "idle" | "wasm" | "model" | "warmup" | "ready" | "failed";

export interface LoadProgress {
  stage: LoadStage;
  message: string;
}

export type Delegate = "GPU" | "CPU";

let landmarkerPromise: Promise<PoseLandmarker> | null = null;
let actualDelegate: Delegate = POSE_PREFERRED_DELEGATE;
let lastError: string | null = null;

/** MediaPipe 要求 detectForVideo 的时间戳严格递增，这里统一发放 */
let lastTimestamp = 0;

/**
 * 取下一个可用的时间戳（毫秒）。
 *
 * 为什么不用 video.currentTime：
 *   视频暂停或掉帧时 currentTime 会重复，SDK 会直接抛错。
 *   performance.now() 全局单调，即使多个组件共用同一个 landmarker 也不会冲突。
 */
export function nextTimestamp(): number {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  return lastTimestamp;
}

/** 当前实际生效的 delegate（GPU 失败后会变成 CPU） */
export function getDelegate(): Delegate {
  return actualDelegate;
}

/** 上一次初始化失败的原因，null 表示没失败过 */
export function getLastError(): string | null {
  return lastError;
}

/** 浏览器是否具备运行条件 */
export function checkEnvironment(): { ok: true } | { ok: false; reason: string } {
  if (typeof window === "undefined") {
    return { ok: false, reason: "当前不在浏览器环境" };
  }
  if (typeof WebAssembly === "undefined") {
    return { ok: false, reason: "浏览器不支持 WebAssembly，无法运行姿态模型" };
  }
  // getUserMedia 只在 HTTPS 或 localhost 可用，http 内网地址会直接没有这个对象
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      reason:
        "当前页面无法访问摄像头。浏览器要求 HTTPS 或 localhost 才能使用摄像头，请用 https:// 地址打开。",
    };
  }
  return { ok: true };
}

/**
 * 获取（并在首次调用时创建）全局唯一的 PoseLandmarker。
 *
 * @param onProgress 加载阶段回调，用于展示「正在下载模型」这类提示
 */
export function getPoseLandmarker(
  onProgress?: (p: LoadProgress) => void
): Promise<PoseLandmarker> {
  if (landmarkerPromise) return landmarkerPromise;

  landmarkerPromise = create(onProgress).catch((err: unknown) => {
    // 失败后清掉缓存，这样「重试」按钮能真正重新加载
    landmarkerPromise = null;
    lastError = describeError(err);
    onProgress?.({ stage: "failed", message: lastError });
    throw err instanceof Error ? err : new Error(lastError);
  });

  return landmarkerPromise;
}

/** 释放模型并允许下次重新加载 */
export function resetPoseLandmarker(): void {
  const pending = landmarkerPromise;
  landmarkerPromise = null;
  lastError = null;
  pending
    ?.then((lm) => {
      try {
        lm.close();
      } catch {
        // 已经关掉或从未初始化成功，忽略
      }
    })
    .catch(() => {
      // 初始化本来就失败了，没有资源可释放
    });
}

/**
 * 对一帧视频做推理。
 *
 * 注意：这个调用是**同步**的，会阻塞主线程。
 * GPU 下 640×480 约 8–15ms，CPU 下 25–45ms。
 * 调用方必须自己控制频率（跳帧），不要每帧都调。
 *
 * @returns 33 个关键点；没检测到人时返回 null
 */
export function detectFromVideo(
  landmarker: PoseLandmarker,
  video: HTMLVideoElement,
  timestamp: number
): PoseLandmarks | null {
  if (video.readyState < 2 || video.videoWidth === 0) return null;

  try {
    const result = landmarker.detectForVideo(video, timestamp);
    const first = result.landmarks?.[0];
    if (!first || first.length === 0) return null;
    return first as PoseLandmarks;
  } catch {
    // 单帧推理异常（时间戳回退、wasm 内部错误）不应该中断整个训练，
    // 当作「这一帧没识别到人」处理，下一帧继续。
    return null;
  }
}

/* ─────────────────────────── 内部 ─────────────────────────── */

async function create(onProgress?: (p: LoadProgress) => void): Promise<PoseLandmarker> {
  const env = checkEnvironment();
  if (!env.ok) throw new Error(env.reason);

  onProgress?.({ stage: "wasm", message: "正在加载推理运行时…" });

  // 动态 import：不进入首屏 bundle，只有进入识别页面才会下载
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(wasmBaseUrl());

  onProgress?.({ stage: "model", message: "正在加载姿态模型…" });

  const build = (delegate: Delegate) =>
    vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl(POSE_MODEL),
        delegate,
      },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    });

  let landmarker: PoseLandmarker;
  if (POSE_PREFERRED_DELEGATE === "GPU") {
    try {
      landmarker = await build("GPU");
      actualDelegate = "GPU";
    } catch {
      // 集显 / 远程桌面 / 驱动异常时 GPU 会失败，回退 CPU 只影响速度
      onProgress?.({ stage: "model", message: "GPU 不可用，正在切换到 CPU 模式…" });
      landmarker = await build("CPU");
      actualDelegate = "CPU";
    }
  } else {
    landmarker = await build("CPU");
    actualDelegate = "CPU";
  }

  onProgress?.({ stage: "warmup", message: "正在预热模型…" });
  warmup(landmarker);

  onProgress?.({ stage: "ready", message: "模型已就绪" });
  return landmarker;
}

/**
 * 预热：跑一帧空白图。
 *
 * 首帧通常包含 shader 编译，耗时可能是稳定后的 10 倍以上。
 * 提前跑掉，学生点「开始」时第一帧才不会卡一下。
 */
function warmup(landmarker: PoseLandmarker): void {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    landmarker.detectForVideo(canvas, nextTimestamp());
  } catch {
    // 预热失败不影响后续使用，忽略
  }
}

function describeError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);

  if (/fetch|network|Failed to load|404|NetworkError/i.test(msg)) {
    return `模型文件加载失败，请检查静态资源地址是否可访问（当前配置：${modelUrl(
      POSE_MODEL
    )}）。原始错误：${msg}`;
  }
  if (/WebGL|GL_|gpu/i.test(msg)) {
    return `图形加速初始化失败，且 CPU 回退也未成功。原始错误：${msg}`;
  }
  if (/wasm|WebAssembly/i.test(msg)) {
    return `推理运行时加载失败，请检查 wasm 目录（${wasmBaseUrl()}）是否完整。原始错误：${msg}`;
  }
  return msg;
}
