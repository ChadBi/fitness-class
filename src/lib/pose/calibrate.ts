/**
 * 录制后自动校准：让骨架与示范视频对齐。
 *
 * 为什么要自动校准：
 *   偏移量理论上可以用 performance.now() 算（Recorded start vs 模板 t=0），
 *   但 MediaRecorder 从 start() 到真正编出第一帧有几百毫秒的预热，
 *   这段时间无法从 API 拿到，导致视频偏移系统性偏大（实测约 +250ms），
 *   表现为「骨架比真人慢半拍」。
 *
 * 做法：拿录好的视频当数据源，在若干时刻重跑一次姿态推理，得到「画面里人此刻的姿态」，
 *       再与模板在候选时间偏移下的帧比较，取平均关键点距离最小者。
 *       这就是用真实数据反推对齐，不依赖任何时间戳假设。
 *
 * 只在预览阶段跑一次（约 1–2 秒），失败就退回理论偏移，不阻塞保存。
 */

import { getPoseLandmarker, nextTimestamp } from "./runtime";
import { LANDMARK_COUNT } from "./landmarks";
import { sampleTrack, createLandmarkBuffer, prepareDisplayTrack } from "./playback";
import type { RoutineTemplate } from "./types";

export interface CalibrationResult {
  /** 校准后的视频偏移（毫秒） */
  offsetMs: number;
  /** 最佳偏移下的平均关键点距离（归一化坐标，0.02 约等于身体宽度的 2%） */
  error: number;
  /** 有效比较次数，太少时结果不可信 */
  samples: number;
}

const SAMPLE_COUNT = 4;
const COARSE_STEP = 100;
const COARSE_RADIUS = 700;
const FINE_STEP = 25;
const FINE_RADIUS = 120;

export async function calibrateVideoOffset(opts: {
  template: RoutineTemplate;
  videoUrl: string;
  roughOffsetMs: number;
  onProgress?: (ratio: number) => void;
}): Promise<CalibrationResult | null> {
  const { template, videoUrl, roughOffsetMs, onProgress } = opts;
  if (typeof document === "undefined") return null;

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("视频加载超时")), 20_000);
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error("视频无法解码"));
      };
    });
    console.info("[calibrate] 视频时长", video.duration.toFixed(2));
    if (!(video.duration > 0.5)) { console.warn("[calibrate] 视频过短"); return null; }

    const lm = await getPoseLandmarker();
    const track = prepareDisplayTrack(template);
    const buf = createLandmarkBuffer();

    // 采样时刻在模板时长内均匀取，避开首尾
    const duration = template.durationMs;
    const times = Array.from(
      { length: SAMPLE_COUNT },
      (_, i) => duration * (0.2 + (0.6 * i) / Math.max(1, SAMPLE_COUNT - 1))
    );

    const detected: Array<{ t: number; pts: Float32Array }> = [];
    // 必须用全局单调递增的时间戳：同一个 landmarker 之前已被学生/教师摄像头用过，\n    // 从 1 重新数会触发 MediaPipe 的 timestamp mismatch\n    let ts = nextTimestamp();
    for (const t of times) {
      const mediaSec = (t + roughOffsetMs) / 1000;
      if (mediaSec <= 0 || mediaSec >= video.duration - 0.05) continue;
      await seek(video, mediaSec);
      const res = lm.detectForVideo(video, nextTimestamp());
      const pts = res.landmarks?.[0];
      if (!pts || pts.length < LANDMARK_COUNT) continue;
      const flat = new Float32Array(LANDMARK_COUNT * 3);
      for (let i = 0; i < LANDMARK_COUNT; i += 1) {
        flat[i * 3] = pts[i].x;
        flat[i * 3 + 1] = pts[i].y;
        flat[i * 3 + 2] = pts[i].visibility ?? 0;
      }
      detected.push({ t, pts: flat });
    }
    console.info("[calibrate] 检出帧", detected.length, "/", times.length);
    if (detected.length < 2) return null;

    const evaluate = (offsetMs: number): { err: number; n: number } => {
      let sum = 0;
      let n = 0;
      for (const d of detected) {
        // 采样位置固定为 d.t + 理论偏移；候选偏移只用于推算「这一刻对应模板的哪个时间」
        const videoMs = d.t + roughOffsetMs;
        const tplTime = videoMs - offsetMs;
        if (tplTime < 0 || tplTime > template.durationMs) continue;
        if (!sampleTrack(track, tplTime, buf)) continue;

        for (let i = 11; i < LANDMARK_COUNT; i += 1) {
          const ax = d.pts[i * 3];
          const ay = d.pts[i * 3 + 1];
          const av = d.pts[i * 3 + 2];
          const b = buf[i];
          if (av < 0.25 || b.visibility < 0.25) continue;
          sum += Math.hypot(ax - b.x, ay - b.y);
          n += 1;
        }
      }
      return { err: n ? sum / n : Number.POSITIVE_INFINITY, n };
    };

    // 粗搜 → 细搜。误差是「归一化坐标的平均距离」，越小越对齐
    let best = { offsetMs: roughOffsetMs, err: Number.POSITIVE_INFINITY, n: 0 };
    const coarseMax = Math.min(video.duration * 1000 - 200, roughOffsetMs + COARSE_RADIUS);
    let k = 0;
    const coarseTotal = Math.floor((coarseMax - (roughOffsetMs - COARSE_RADIUS)) / COARSE_STEP) + 1;
    for (let off = roughOffsetMs - COARSE_RADIUS; off <= coarseMax; off += COARSE_STEP) {
      onProgress?.(Math.min(0.9, (k / Math.max(1, coarseTotal)) * 0.9));
      k += 1;
      const e = evaluate(off);
      if (e.err < best.err) best = { offsetMs: off, err: e.err, n: e.n };
    }
    const fineCenter = best.offsetMs;
    for (let off = fineCenter - FINE_RADIUS; off <= fineCenter + FINE_RADIUS; off += FINE_STEP) {
      onProgress?.(0.95);
      const e = evaluate(off);
      if (e.err < best.err) best = { offsetMs: off, err: e.err, n: e.n };
    }
    onProgress?.(1);

    console.info("[calibrate] 最佳", best.offsetMs, "误差", best.err.toFixed(4), "点数", best.n);
    if (!Number.isFinite(best.err) || best.n < 24) return null;
    return {
      // 夹到合法范围：视频不能从负时间开始，也不能把模板推出视频末尾
      offsetMs: Math.round(Math.max(0, Math.min(video.duration * 1000 - duration - 100, best.offsetMs))),
      error: best.err,
      samples: best.n,
    };
  } catch (err) {
    console.warn("[calibrate] 失败：", err instanceof Error ? err.message : err);
    return null;
  } finally {
    video.src = "";
    video.load();
  }
}

/** 等到该时刻的画面真的解出来（seek 后第一帧） */
function seek(video: HTMLVideoElement, sec: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", onSeeked);
      resolve();
    };
    const onSeeked = () => {
      if (typeof video.requestVideoFrameCallback === "function") {
        video.requestVideoFrameCallback(() => finish());
        // 某些编码 seek 后不回调 rVFC，给一个兜底
        setTimeout(finish, 120);
      } else {
        requestAnimationFrame(() => finish());
      }
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.currentTime = sec;
    setTimeout(finish, 400);
  });
}
