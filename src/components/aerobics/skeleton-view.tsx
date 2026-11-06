"use client";

/**
 * 纯骨架小窗（画中画）。
 *
 * 和 `ReferencePlayer` 的区别：那个放的是「模板帧序列」，这个放的是**当前这一帧**
 * 的实时关键点。教师录制时用它看自己的姿态轮廓，不受摄像头背景干扰。
 *
 * 只画骨架不画视频，所以背景必须自己填——否则透明画布叠在深色底上会看不出边界。
 */

import { useEffect, useRef } from "react";
import { fitCanvasToContain } from "@/lib/pose/canvas-fit";
import { drawSkeleton, type SkeletonStyle } from "@/lib/pose/draw";
import type { PoseLandmarks } from "@/lib/pose/types";
export interface SkeletonViewProps {
  landmarks: PoseLandmarks | null;
  /** 画面宽高比（宽/高），用来按录制时的几何还原。默认 4:3 */
  aspect?: number;
  className?: string;
  /** 左上角标签；传 null 不显示 */
  label?: string | null;
  mirror?: boolean;
  drawStyle?: SkeletonStyle;
  background?: string;
}

export function SkeletonView({
  landmarks,
  aspect = 4 / 3,
  className = "",
  label = "骨架",
  mirror = false,
  drawStyle = "skin",
  background = "rgba(9, 14, 26, 0.92)",
}: SkeletonViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lmsRef = useRef(landmarks);
  const styleRef = useRef(drawStyle);
  const aspectRef = useRef(aspect);
  lmsRef.current = landmarks;
  styleRef.current = drawStyle;
  aspectRef.current = aspect;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const draw = () => {
      // 用「虚拟像素」而不是 1 单位：drawSkeleton 的粗细/半径都按像素算，
      // 传 1 会让躯干长度只有 0.2 个单位，直接被退化判断挡掉、什么都画不出来。
      const view = fitCanvasToContain(canvas, ctx, aspectRef.current * 1000, 1000);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!view) return;

      const lms = lmsRef.current;
      if (!lms) return;
      ctx.setTransform(view.a, 0, 0, view.a, view.e, view.f);
      drawSkeleton(ctx, lms, { width: view.vw, height: view.vh, style: styleRef.current });
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [landmarks, aspect, drawStyle, background]);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div className={`h-full w-full ${mirror ? "[transform:scaleX(-1)]" : ""}`}>
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>
      {label && (
        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-black/55 px-2 py-[1px] text-[10px] font-bold text-white backdrop-blur-sm">
          {label}
        </span>
      )}
    </div>
  );
}
