"use client";

/**
 * 标准动作参照播放器：骨架 / 老师真人视频 / 两者叠加。
 *
 * 骨架来自关键点模板（与评分同一份数据），视频是录制时同步保存的示范录像（可选）。
 *
 * 流畅度的关键：
 *  - 画面由 requestAnimationFrame 驱动，跟随屏幕刷新率（60Hz），不依赖父组件 setState；
 *  - 骨架用 playback.ts 的平滑 + Catmull-Rom 插值，10Hz 的旧模板也能连续运动。
 *
 * 时间来源优先级：
 *  1. timeMs（受控，静止画面/拖动定位）；
 *  2. clock()（外部时钟，训练时与学生动作同一时间轴）；
 *  3. 视频的 currentTime（有视频且在显示时，视频就是时钟，骨架跟着它）；
 *  4. 内部时钟（支持 playing / rate / seek / loop）。
 * 1、2 两种模式下视频反过来追随时间：小偏差微调播放速度，大偏差直接跳。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { clearAll, fitCanvasToContain } from "@/lib/pose/canvas-fit";
import { drawSkeleton, type JointHighlight, type SkeletonStyle } from "@/lib/pose/draw";
import { createLandmarkBuffer, prepareDisplayTrack, sampleTrack } from "@/lib/pose/playback";
import type { RoutineTemplate } from "@/lib/pose/types";

export type ReferenceView = "skeleton" | "video" | "overlay";

export interface RoutineVideo {
  src: string;
  mime: string;
  /** 视频第 0 秒对应模板的 -offsetMs：模板 t 对应视频 (t + offsetMs) / 1000 秒 */
  offsetMs: number;
}

export interface ReferencePlayerProps {
  template: RoutineTemplate;
  timeMs?: number;
  clock?: () => number;
  autoplay?: boolean;
  playing?: boolean;
  rate?: number;
  seek?: { t: number; key: number };
  loop?: boolean;
  video?: RoutineVideo | null;
  view?: ReferenceView;
  mirror?: boolean;
  className?: string;
  label?: string | null;
  drawStyle?: SkeletonStyle;
  background?: string;
  bare?: boolean;
  highlight?: JointHighlight;
  onTime?: (ms: number) => void;
  /**
   * 是否播放示范视频自带的声音。默认静音：
   * 浏览器不允许有声自动播放，必须由用户点一下（那个点击就是激活手势）。
   */
  sound?: boolean;
}

const SYNC_SEEK_MS = 120;
const SYNC_NUDGE_MS = 40;

export function ReferencePlayer({
  template,
  timeMs,
  clock,
  autoplay = true,
  playing = true,
  rate = 1,
  seek,
  loop = true,
  video = null,
  view = "skeleton",
  mirror = false,
  className = "",
  label = "标准动作",
  drawStyle = "skin",
  background = "#000",
  bare = false,
  highlight,
  onTime,
  sound = false,
}: ReferencePlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  /** 视频是否已经能出画面（没缓冲完时显示「加载中」，避免看着像坏了） */
  const [videoReady, setVideoReady] = useState(false);
  /**
   * 是否已经有过用户手势。浏览器只允许「带声音的播放」发生在手势之后：
   * 偏好默认开，但要等用户第一次点击（切视图、点播放、开始训练都算）才真的出声。
   * 在那之前视频照常静音播放，画面与时间轴不受影响。
   */
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  const track = useMemo(() => prepareDisplayTrack(template), [template]);
  const duration = Math.max(1, template.durationMs);

  const hasVideo = !!video && !videoFailed;
  // 视频放不了（编码不支持/网络失败/文件缺失）时自动退回骨架，别让学生对着黑屏
  const effView: ReferenceView = hasVideo ? view : "skeleton";
  const showVideo = effView !== "skeleton";
  /** 需要声音，并且已经拿到用户手势 */
  const audioActive = hasVideo && !!sound && audioUnlocked;
  /** 想要声音但还没被浏览器放行：提示一下，点击页面即可 */
  const audioPending = hasVideo && !!sound && !audioUnlocked && videoReady;

  // 所有会变的输入放进 ref：rAF 循环只建一次，不随 props 重启
  const live = useRef({
    timeMs, clock, autoplay, playing, rate, loop, video, effView, mirror,
    drawStyle, highlight, onTime, track, duration, meta: template.meta, audioActive,
  });
  live.current = {
    timeMs, clock, autoplay, playing, rate, loop, video, effView, mirror,
    drawStyle, highlight, onTime, track, duration, meta: template.meta, audioActive,
  };

  const internalRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  useEffect(() => {
    if (seek) pendingSeekRef.current = Math.min(Math.max(0, seek.t), duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek?.key]);

  useEffect(() => {
    setVideoFailed(false);
    setVideoReady(false);
  }, [video?.src]);

  /**
   * 先试着直接带声播放：有些浏览器/用户已经有足够媒体互动历史会放行，
   * 这样「默认开」就真的进页面就有音乐。被拒时退回静音，等首次点击再解锁。
   */
  useEffect(() => {
    if (!sound || !video || videoFailed || audioUnlocked || !videoReady) return;
    const v = videoRef.current;
    if (!v) return;
    let cancelled = false;
    void (async () => {
      try {
        v.muted = false;
        await v.play();
        if (!cancelled) setAudioUnlocked(true);
      } catch {
        v.muted = true;
        if (!cancelled) setAudioUnlocked(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sound, video, videoFailed, audioUnlocked, videoReady]);

  useEffect(() => {
    if (audioUnlocked) return;
    const unlock = () => setAudioUnlocked(true);
    window.addEventListener("pointerdown", unlock, { once: true, capture: true });
    window.addEventListener("keydown", unlock, { once: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, [audioUnlocked]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const buffer = createLandmarkBuffer();
    let raf = 0;
    let lastNow = 0;
    let lastReport = -1e9;

    const syncVideo = (v: HTMLVideoElement, tplT: number, advancing: boolean, offsetMs: number) => {
      if (v.readyState < 1) return;
      const want = (tplT + offsetMs) / 1000;
      const drift = (v.currentTime - want) * 1000;
      if (Math.abs(drift) > SYNC_SEEK_MS) {
        v.currentTime = Math.max(0, want);
        v.playbackRate = 1;
      } else if (advancing && Math.abs(drift) > SYNC_NUDGE_MS) {
        v.playbackRate = drift > 0 ? 0.97 : 1.03;
      } else if (advancing) {
        v.playbackRate = 1;
      }
      if (advancing && v.paused) void v.play().catch(() => undefined);
      if (!advancing && !v.paused) v.pause();
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const p = live.current;
      const dt = lastNow ? Math.min(100, now - lastNow) : 0;
      lastNow = now;
      const v = videoRef.current;
      // 纯骨架视图也可以只放声音：把视频当作「不显示的音轨」继续走时间轴
      const videoActive = !!v && !!p.video && (p.effView !== "skeleton" || p.audioActive);
      const offsetMs = p.video?.offsetMs ?? 0;

      // ── 1. 取当前模板时间 ──
      let t: number;
      if (p.timeMs !== undefined) {
        t = p.timeMs;
        if (videoActive && v) syncVideo(v, t, false, offsetMs);
      } else if (p.clock) {
        const next = p.clock();
        const advancing = Math.abs(next - internalRef.current) > 0.5;
        t = next;
        internalRef.current = next;
        if (videoActive && v) syncVideo(v, t, advancing, offsetMs);
      } else {
        const runInternal = p.autoplay && p.playing;
        const seekTo = pendingSeekRef.current;
        if (seekTo !== null) {
          pendingSeekRef.current = null;
          internalRef.current = seekTo;
          if (videoActive && v && v.readyState >= 1) v.currentTime = (seekTo + offsetMs) / 1000;
        }
        if (videoActive && v && v.readyState >= 2) {
          // 视频就是时钟
          v.playbackRate = p.rate;
          if (runInternal && v.paused && !v.ended) void v.play().catch(() => undefined);
          if (!runInternal && !v.paused) v.pause();
          let vt = v.currentTime * 1000 - offsetMs;
          if (vt >= p.duration || v.ended) {
            if (p.loop && runInternal) {
              v.currentTime = offsetMs / 1000;
              vt = 0;
            } else {
              vt = Math.min(vt, p.duration);
            }
          }
          internalRef.current = Math.max(0, vt);
        } else if (runInternal) {
          let next = internalRef.current + dt * p.rate;
          if (next >= p.duration) next = p.loop ? next % p.duration : p.duration;
          internalRef.current = next;
        }
        t = internalRef.current;
      }

      if (p.onTime && Math.abs(now - lastReport) >= 250) {
        lastReport = now;
        p.onTime(t);
      }

      // ── 2. 画骨架（纯视频视图不画） ──
      const view = fitCanvasToContain(canvas, ctx, p.meta.videoW, p.meta.videoH);
      clearAll(ctx, canvas);
      if (!view || p.effView === "video") return;
      if (!sampleTrack(p.track, t, buffer)) return;
      ctx.setTransform(view.a, 0, 0, view.a, view.e, view.f);
      drawSkeleton(ctx, buffer, {
        width: view.vw,
        height: view.vh,
        // 叠在真人上用线条，不用实心人形，否则会把老师挡住
        style: p.effView === "overlay" ? "stick" : p.drawStyle,
        highlight: p.highlight,
        time: now,
      });
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 切回纯骨架时暂停视频省解码；但如果还要放原声，就不能暂停
  useEffect(() => {
    const v = videoRef.current;
    if (v && !showVideo && !audioActive && !v.paused) v.pause();
  }, [showVideo, audioActive]);

  return (
    <div
      className={`relative overflow-hidden ${bare ? "" : "rounded-card border border-line"} ${className}`}
      style={{ background: showVideo ? "#000" : background }}
    >
      <div className={`relative h-full w-full ${mirror ? "[transform:scaleX(-1)]" : ""}`}>
        {video && !videoFailed && (
          <video
            ref={videoRef}
            src={video.src}
            muted={!audioActive}
            playsInline
            preload="auto"
            disablePictureInPicture
            className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${
              showVideo ? "opacity-100" : "opacity-0"
            }`}
            onError={() => setVideoFailed(true)}
            onLoadedData={() => setVideoReady(true)}
            onCanPlay={() => setVideoReady(true)}
            onEmptied={() => setVideoReady(false)}
          />
        )}
        <canvas ref={canvasRef} data-reference-canvas="" className="absolute inset-0 block h-full w-full" />
      </div>
      {label && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/55 px-2 py-[2px] text-[11px] font-bold text-white backdrop-blur-sm">
          {label}
        </span>
      )}
      {video && !videoFailed && audioPending && (
        <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full bg-black/55 px-3 py-1 text-[11.5px] text-white/85 backdrop-blur-sm">
            点击页面任意处即可播放原声
          </span>
        </span>
      )}
      {video && !videoFailed && showVideo && !videoReady && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/55 px-3 py-1.5 text-[12px] text-white/85 backdrop-blur-sm">
            真人视频加载中…
          </span>
        </span>
      )}
      {video && videoFailed && (
        <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full bg-black/60 px-3 py-1.5 text-[11.5px] text-white/85 backdrop-blur-sm">
            示范视频无法播放，已显示骨架
          </span>
        </span>
      )}
    </div>
  );
}
