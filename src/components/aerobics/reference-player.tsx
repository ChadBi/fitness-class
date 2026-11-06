"use client";

/**
 * 标准动作参照播放器。
 *
 * 不存标准视频——只存关键点序列，这里把它按时间回放成骨骼动画。
 * 好处：
 *  - 一个 3 分钟套路占 300KB 而不是 200MB 视频；
 *  - 不涉及任何视频存储、转码、跨域和隐私问题；
 *  - 与评分用的是同一份数据，学生看到的参照就是评分依据。
 */

import { useEffect, useRef } from "react";
import { clearAll, fitCanvasToContain } from "@/lib/pose/canvas-fit";
import { drawSkeleton, type SkeletonStyle } from "@/lib/pose/draw";
import type { RoutineTemplate } from "@/lib/pose/types";

export interface ReferencePlayerProps {
  template: RoutineTemplate;
  /** 受控时间（毫秒）。传了就按这个时间画，不自己走时钟 */
  timeMs?: number;
  /** 未传 timeMs 时是否自动循环播放 */
  autoplay?: boolean;
  mirror?: boolean;
  className?: string;
  /** 左上角标签；传 null 不显示 */
  label?: string | null;
  /** 骨架画法 */
  drawStyle?: SkeletonStyle;
  /** 背景色（画中画小窗用深色，主画面用黑色） */
  background?: string;
  /** 去掉圆角与描边（铺满视口时用） */
  bare?: boolean;
}

export function ReferencePlayer({
  template,
  timeMs,
  autoplay = true,
  mirror = false,
  className = "",
  label = "标准动作",
  drawStyle = "stick",
  background = "#000",
  bare = false,
}: ReferencePlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const templateRef = useRef(template);
  const timeRef = useRef(timeMs ?? 0);

  useEffect(() => {
    templateRef.current = template;
  }, [template]);

  useEffect(() => {
    timeRef.current = timeMs ?? 0;
  }, [timeMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = (t: number) => {
      const tpl = templateRef.current;
      const { videoW, videoH } = tpl.meta;
      const view = fitCanvasToContain(canvas, ctx, videoW, videoH);
      clearAll(ctx, canvas);
      if (!view) return;

      const idx = Math.min(
        tpl.frameCount - 1,
        Math.max(0, Math.round((t / 1000) * tpl.sampleFps))
      );

      /**
       * 模板里可能有「没检出人」的空帧（录制时模型短暂丢了目标）。
       * 直接 `return` 会闪一下空白，观感像卡帧——学生端小窗里尤其明显，
       * 刚切过去正好撞上空帧，会以为画面坏了。
       * 这里在附近找一个有效帧顶上，最多找 ±12 帧（10Hz 下约 1.2 秒）。
       */
      let lms = tpl.frames[idx];
      if (!lms) {
        for (let d = 1; d <= 12 && !lms; d += 1) {
          lms = tpl.frames[idx - d] ?? tpl.frames[idx + d] ?? null;
        }
      }
      if (!lms) return;

      ctx.setTransform(view.a, 0, 0, view.a, view.e, view.f);
      drawSkeleton(ctx, lms, { width: view.vw, height: view.vh, style: drawStyle });
    };

    // 受控模式：只在时间变化时重绘
    if (timeMs !== undefined) {
      draw(timeMs);
      const ro = new ResizeObserver(() => draw(timeRef.current));
      ro.observe(canvas);
      return () => ro.disconnect();
    }

    if (!autoplay) {
      draw(0);
      const ro = new ResizeObserver(() => draw(timeRef.current));
      ro.observe(canvas);
      return () => ro.disconnect();
    }

    let raf = 0;
    const started = performance.now();
    const duration = Math.max(1, template.durationMs);
    const loop = (now: number) => {
      const t = (now - started) % duration;
      timeRef.current = t;
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [template, timeMs, autoplay, drawStyle]);

  return (
    <div
      className={`relative overflow-hidden ${bare ? "" : "rounded-card border border-line"} ${className}`}
      style={{ background }}
    >
      <div className={`h-full w-full ${mirror ? "[transform:scaleX(-1)]" : ""}`}>
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
      {label && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/55 px-2 py-[2px] text-[11px] font-bold text-white backdrop-blur-sm">
          {label}
        </span>
      )}
    </div>
  );
}
