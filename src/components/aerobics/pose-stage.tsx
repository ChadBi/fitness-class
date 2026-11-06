"use client";

/**
 * 摄像头 + 姿态识别的舞台组件。
 *
 * 职责边界很清楚：
 *  - 这里只管「拿到关键点」：开摄像头、跑推理、画骨架、报性能。
 *  - 不判断动作对不对、不算分——那是 lib/pose 的事，由父组件通过 onFrame 接。
 *
 * 几个必须做对的细节：
 *  1. **镜像只用 CSS**。selfie 视角翻转交给容器的 transform，
 *     绝不翻转喂给模型的画面，也绝不翻转关键点坐标，否则左右肢体会反。
 *  2. **骨架与视频必须像素对齐**。video 用 object-contain 会留黑边，
 *     画布必须按同样的 contain 变换绘制，否则骨骼会整体偏移。
 *  3. **StrictMode 下不能起两个循环**。用 disposed 标志 + 可取消的调度器。
 *  4. **卸载必须释放摄像头**。不 stop track 的话摄像头指示灯会一直亮着。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { clearAll, fitCanvasToContain } from "@/lib/pose/canvas-fit";
import { POSE_INFER_FPS, POSE_VISIBILITY_THRESHOLD } from "@/lib/pose/config";
import { drawSkeleton, type JointHighlight, type SkeletonStyle } from "@/lib/pose/draw";
import { createLandmarkBuffer } from "@/lib/pose/playback";
import { DisplayFollower, LandmarkOneEuro } from "@/lib/pose/filter";
import { LANDMARK_COUNT } from "@/lib/pose/landmarks";
import { LandmarkSmoother, normalizeLandmarks, type NormLandmarks } from "@/lib/pose/normalize";
import {
  checkEnvironment,
  detectFromVideo,
  getDelegate,
  getPoseLandmarker,
  nextTimestamp,
  type LoadProgress,
} from "@/lib/pose/runtime";
import type { PoseLandmarks } from "@/lib/pose/types";
import { ModelGate } from "./model-gate";

/** 一帧的产出，交给父组件决定怎么用 */
export interface LiveFrame {
  /** 相对组件开始运行的毫秒数（推理完成时刻，训练评分用） */
  t: number;
  /**
   * 这一帧在摄像头画面上的呈现时刻（video.currentTime × 1000）。
   * 录制模板必须用它：推理有几十到几百毫秒的耗时，
   * 用完成时刻当时间戳会让模板整体晚于画面，回放时骨架就比人慢半拍。
   */
  mediaMs?: number;
  /** 推理开始前的 performance.now()（用于计算示范视频偏移，不含推理耗时） */
  perfMs?: number;
  /** 原始关键点，用于绘制 */
  raw: PoseLandmarks | null;
  /** 归一化 + 平滑后的关键点，用于计算特征 */
  norm: NormLandmarks | null;
}

export interface PoseStats {
  /** 实际推理帧率 */
  fps: number;
  /** 单帧推理耗时 p95（毫秒） */
  p95Ms: number;
  /** 当前 delegate */
  delegate: "GPU" | "CPU";
  /** 本帧可见关键点数 */
  visiblePoints: number;
  /** 已处理帧数 */
  frames: number;
}

export interface PoseStageProps {
  /** 打开摄像头 */
  cameraOn: boolean;
  /** 开始推理（暂停时保持摄像头画面但不推理） */
  running: boolean;
  /** 每处理一帧回调一次 */
  onFrame?: (frame: LiveFrame) => void;
  /** 性能统计，约每秒一次 */
  onStats?: (stats: PoseStats) => void;
  /** 错误回调（摄像头 / 模型） */
  onError?: (message: string | null) => void;
  /**
   * 摄像头真的出图了（权限通过、video 已 play）。
   *
   * 为什么不能只用 cameraOn 判断：cameraOn 只是「用户点了按钮」，
   * 权限被拒或设备被占用时它也是 true。父组件要靠这个回调区分
   * 「想开」和「开成了」——否则会出现「按钮说摄像头已开、画面却全黑」。
   */
  onCameraReady?: () => void;
  /** 模型加载完成，可以开始推理 */
  onModelReady?: () => void;
  /** 摄像头实际出图尺寸，模板录制需要它来记录宽高比 */
  onVideoSize?: (width: number, height: number) => void;
  /** 摄像头流就绪 / 释放（null）。录制页用它同步录示范视频 */
  onStream?: (stream: MediaStream | null) => void;
  /** 需要在身体上标出的错误关节 */
  highlight?: JointHighlight;
  /** 画布上的叠加层（倒计时、提示文字） */
  overlay?: React.ReactNode;
  /** 自拍镜像，仅影响显示 */
  mirror?: boolean;
  /** 推理帧率，默认取环境变量 */
  inferFps?: number;
  /** 骨架画法：火柴人 / 蒙皮人形 */
  drawStyle?: SkeletonStyle;
  /** 去掉圆角与描边（铺满视口时用） */
  bare?: boolean;
  /**
   * 左上角是否显示 `GPU / n/33 点` 小角标。
   *
   * 铺满视口的场景（录制页、训练页）左上角被「← 返回」占着，
   * 角标压上去就是两行字糊在一起。这两个页面底部本来就有更详细的
   * 推理统计条，角标纯属重复，关掉。
   */
  hud?: boolean;
  /** 外框样式 */
  className?: string;
}

const LATENCY_WINDOW = 60;

export function PoseStage({
  cameraOn,
  running,
  onFrame,
  onStats,
  onError,
  onCameraReady,
  onModelReady,
  onVideoSize,
  onStream,
  highlight,
  overlay,
  mirror = true,
  inferFps = POSE_INFER_FPS,
  drawStyle = "stick",
  bare = false,
  hud = true,
  className = "",
}: PoseStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [delegate, setDelegate] = useState<"GPU" | "CPU">(getDelegate());
  const [reloadKey, setReloadKey] = useState(0);
  const [visiblePoints, setVisiblePoints] = useState(0);
  /** 摄像头是否已出图（只给 data 属性用，不驱动渲染） */
  const cameraReadyRef = useRef(false);

  const landmarkerRef = useRef<Awaited<ReturnType<typeof getPoseLandmarker>> | null>(null);
  const smootherRef = useRef(new LandmarkSmoother(70));
  const runningRef = useRef(running);
  const startTsRef = useRef(0);
  // 画法放进 ref：切换火柴人/蒙皮不该重启整个推理循环
  const drawStyleRef = useRef(drawStyle);
  drawStyleRef.current = drawStyle;
  const highlightRef = useRef(highlight);
  highlightRef.current = highlight;
  const onStreamRef = useRef(onStream);
  onStreamRef.current = onStream;

  // 回调放进 ref，避免父组件每次渲染都重建整个推理循环
  const onFrameRef = useRef(onFrame);
  const onStatsRef = useRef(onStats);
  const onErrorRef = useRef(onError);
  const onCameraReadyRef = useRef(onCameraReady);
  const onModelReadyRef = useRef(onModelReady);
  const onVideoSizeRef = useRef(onVideoSize);
  useEffect(() => {
    onFrameRef.current = onFrame;
    onStatsRef.current = onStats;
    onErrorRef.current = onError;
    onCameraReadyRef.current = onCameraReady;
    onModelReadyRef.current = onModelReady;
    onVideoSizeRef.current = onVideoSize;
  }, [onFrame, onStats, onError, onCameraReady, onModelReady, onVideoSize]);

  useEffect(() => {
    runningRef.current = running;
    if (running) {
      // 每次开始都重置计时与平滑，避免上一段的姿态拖拽这一段
      startTsRef.current = performance.now();
      smootherRef.current.reset();
    }
  }, [running]);

  /* ─────────────────────── 摄像头 ─────────────────────── */

  useEffect(() => {
    if (!cameraOn) {
      setCameraError(null);
      return;
    }

    const env = checkEnvironment();
    if (!env.ok) {
      setCameraError(env.reason);
      onErrorRef.current?.(env.reason);
      return;
    }

    let disposed = false;
    let stream: MediaStream | null = null;

    const open = async () => {
      // StrictMode 双挂载时，第一次的 track 可能还没完全释放，
      // 立刻再开一次会抛 NotReadableError，所以允许重试一次。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30, max: 30 },
              facingMode: "user",
            },
            audio: false,
          });

          if (disposed) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }

          stream = s;
          const v = videoRef.current;
          if (!v) return;
          v.srcObject = s;
          await v.play();
          if (!disposed) {
            setCameraError(null);
            onErrorRef.current?.(null);
            onStreamRef.current?.(s);
            if (v.videoWidth > 0) {
              onVideoSizeRef.current?.(v.videoWidth, v.videoHeight);
            }
            // 播放成功才算真的开了，权限被拒时不会走到这里
            cameraReadyRef.current = true;
            onCameraReadyRef.current?.();
          }
          return;
        } catch (err) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          if (!disposed) {
            const msg = describeCameraError(err);
            setCameraError(msg);
            onErrorRef.current?.(msg);
          }
        }
      }
    };

    void open();

    return () => {
      disposed = true;
      if (stream) onStreamRef.current?.(null);
      stream?.getTracks().forEach((t) => t.stop());
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.srcObject = null;
      }
    };
  }, [cameraOn]);

  /* ─────────────────────── 模型 ─────────────────────── */

  useEffect(() => {
    if (!cameraOn) return;

    let disposed = false;
    setModelError(null);
    setModelReady(false);

    getPoseLandmarker((p) => {
      if (!disposed) setProgress(p);
    })
      .then((lm) => {
        if (disposed) return;
        landmarkerRef.current = lm;
        setDelegate(getDelegate());
        setModelReady(true);
        onModelReadyRef.current?.();
      })
      .catch((err: unknown) => {
        if (disposed) return;
        landmarkerRef.current = null;
        const msg = err instanceof Error ? err.message : String(err);
        setModelError(msg);
        onErrorRef.current?.(msg);
      });

    return () => {
      disposed = true;
    };
  }, [cameraOn, reloadKey]);

  /* ─────────────────────── 推理循环 ─────────────────────── */

  useEffect(() => {
    if (!cameraOn) return;

    let disposed = false;
    let cancelCurrent: (() => void) | null = null;

    const interval = 1000 / Math.max(1, inferFps);
    let lastInfer = 0;
    let frameCount = 0;
    let fpsWindowStart = performance.now();
    let fpsCount = 0;
    let lastEmit = 0;
    const latencies: number[] = [];
    const euro = new LandmarkOneEuro();
    const follower = new DisplayFollower(45);
    const filtered = createLandmarkBuffer();

    const tick = (now: number) => {
      if (disposed) return;
      cancelCurrent = scheduleNext(videoRef.current, tick);

      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const view = fitCanvasToContain(canvas, ctx, video.videoWidth, video.videoHeight);

      // 未运行：只保留摄像头预览，清掉骨架，不做推理
      if (!runningRef.current || !landmarkerRef.current) {
        clearAll(ctx, canvas);
        follower.reset();
        euro.reset();
        return;
      }

      /**
       * 骨架每个视频帧都画，推理按 inferFps 跳帧。
       * 以前只在推理帧上画：画面 30 帧、骨架只跳 15 次，看着一顿一顿。
       * 现在推理帧更新目标（One-Euro 去抖），其余帧由 follower 平滑逼近目标。
       */
      const paint = () => {
        clearAll(ctx, canvas);
        const shown = follower.step(now);
        if (!shown || !view) return;
        ctx.setTransform(view.a, 0, 0, view.a, view.e, view.f);
        drawSkeleton(ctx, shown, {
          width: view.vw,
          height: view.vh,
          style: drawStyleRef.current,
          highlight: highlightRef.current,
          time: now,
        });
      };

      // 跳帧：视频可能 30fps，但推理只要 15fps，多出来的帧只画不推理
      if (now - lastInfer < interval) {
        paint();
        return;
      }
      lastInfer = now;

      // 推理开始前取时间：perfMs 不含推理耗时，mediaMs 就是画面自己的时钟
      const perfMs = performance.now();
      const mediaMs = video.currentTime * 1000;
      const t0 = performance.now();
      const lms = detectFromVideo(landmarkerRef.current, video, nextTimestamp());
      const cost = performance.now() - t0;

      frameCount += 1;
      fpsCount += 1;
      latencies.push(cost);
      if (latencies.length > LATENCY_WINDOW) latencies.shift();

      follower.setTarget(euro.push(lms, now, filtered) ? filtered : null);
      paint();

      let visible = 0;
      if (lms) {
        for (let i = 0; i < LANDMARK_COUNT; i += 1) {
          if (lms[i] && lms[i].visibility >= POSE_VISIBILITY_THRESHOLD) visible += 1;
        }
      }

      const t = performance.now() - startTsRef.current;
      const norm = smootherRef.current.push(
        lms ? normalizeLandmarks(lms, video.videoWidth / Math.max(1, video.videoHeight)) : null,
        t
      );

      onFrameRef.current?.({ t, raw: lms, norm, mediaMs, perfMs });

      // 统计每秒上报一次，避免高频 setState 引起重渲染
      if (now - lastEmit >= 1000) {
        const elapsed = (now - fpsWindowStart) / 1000;
        const fps = elapsed > 0 ? fpsCount / elapsed : 0;
        lastEmit = now;
        fpsWindowStart = now;
        fpsCount = 0;
        setVisiblePoints(visible);
        onStatsRef.current?.({
          fps: Math.round(fps * 10) / 10,
          p95Ms: percentile(latencies, 0.95),
          delegate: getDelegate(),
          visiblePoints: visible,
          frames: frameCount,
        });
      }
    };

    cancelCurrent = scheduleNext(videoRef.current, tick);

    return () => {
      disposed = true;
      cancelCurrent?.();
      // 清空画布，避免暂停后残留上一帧的骨架
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) clearAll(ctx, canvas);
    };
  }, [cameraOn, inferFps]);

  const retry = useCallback(() => {
    setModelError(null);
    setModelReady(false);
    setProgress(null);
    setReloadKey((k) => k + 1);
  }, []);

  const error = cameraError ?? modelError;

  return (
    <div
      // 测试钩子：无头脚本无法从 HUD 读状态（沉浸式页面 hud 关闭），用 data 属性给出确定信号
      data-pose-ready={modelReady && !error ? "true" : "false"}
      data-camera-ready={cameraReadyRef.current ? "true" : "false"}
      className={`relative overflow-hidden bg-black ${
        bare ? "" : "rounded-card border border-line"
      } ${className}`}
    >
      <div className={`relative h-full w-full ${mirror ? "[transform:scaleX(-1)]" : ""}`}>
        <video
          ref={videoRef}
          className="block h-full w-full object-contain"
          playsInline
          muted
          autoPlay
        />
        <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>

      {!cameraOn && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card/95">
          <div className="text-[13px] font-semibold text-ink">摄像头未开启</div>
          <p className="max-w-[360px] text-center text-[12px] leading-relaxed text-sub">
            点击「打开摄像头」开始。请让全身进入画面，与镜头保持 2.5–3 米距离。
          </p>
        </div>
      )}

      {cameraOn && error && (
        <div className="absolute inset-0 bg-card/95">
          <ModelGate progress={null} error={error} onRetry={cameraError ? undefined : retry} />
        </div>
      )}

      {cameraOn && !error && !modelReady && (
        <div className="absolute inset-0 bg-card/95">
          <ModelGate
            progress={progress}
            error={null}
            delegateNote={delegate === "CPU" ? "当前使用 CPU 推理，帧率会低一些。" : null}
          />
        </div>
      )}

      {overlay}

      {hud && modelReady && !error && cameraOn && (
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1">
          <span className="num rounded-full bg-black/55 px-2 py-[2px] text-[12px] text-white backdrop-blur-sm">
            {delegate}
          </span>
          <span className="num rounded-full bg-black/55 px-2 py-[2px] text-[12px] text-white backdrop-blur-sm">
            {visiblePoints}/33 点
          </span>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────── 工具 ─────────────────────── */

/** 优先用 requestVideoFrameCallback：只在真的有新帧时触发，省电 */
function scheduleNext(
  video: HTMLVideoElement | null,
  fn: (t: number) => void
): () => void {
  if (video && typeof video.requestVideoFrameCallback === "function") {
    const id = video.requestVideoFrameCallback((now) => fn(now));
    return () => {
      try {
        video.cancelVideoFrameCallback?.(id);
      } catch {
        // 视频已卸载，忽略
      }
    };
  }
  const id = requestAnimationFrame(fn);
  return () => cancelAnimationFrame(id);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return Math.round(sorted[idx] * 10) / 10;
}

function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "摄像头权限被拒绝。请在浏览器地址栏的权限设置里允许本网站使用摄像头，然后重试。";
    case "NotFoundError":
    case "OverconstrainedError":
      return "没有找到可用的摄像头。请检查设备是否连接，或换一台设备。";
    case "NotReadableError":
      return "摄像头被其他程序占用（如会议软件、其他浏览器标签页）。关闭后重试。";
    default:
      return `无法打开摄像头：${err instanceof Error ? err.message : String(err)}`;
  }
}
