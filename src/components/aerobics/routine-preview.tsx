"use client";

/**
 * 教师端的模板预览：按需拉取帧数据并回放成骨骼动画。
 *
 * 只拉二进制、不拉视频。预览与评分用的是同一份模板，
 * 教师看到的参照就是学生评分时的基准，不存在「演示和评分不一致」。
 */

import { useCallback, useEffect, useState } from "react";
import { decodeTemplate } from "@/lib/pose/template";
import type { RoutineSegment, RoutineTemplate, TemplateMeta } from "@/lib/pose/types";
import { ReferencePlayer } from "./reference-player";

export interface RoutinePreviewProps {
  routineId: string;
  meta: TemplateMeta;
  segments: RoutineSegment[];
  sampleFps: number;
  frameCount: number;
  className?: string;
}

export function RoutinePreview({
  routineId,
  meta,
  segments,
  sampleFps,
  frameCount,
  className = "aspect-video w-full",
}: RoutinePreviewProps) {
  const [template, setTemplate] = useState<RoutineTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/aerobics/routines/${routineId}/frames`);
      if (!res.ok) throw new Error(`模板加载失败（HTTP ${res.status}）`);
      const buf = new Uint8Array(await res.arrayBuffer());
      setTemplate(decodeTemplate(buf, meta, segments, sampleFps, frameCount));
    } catch (err) {
      setError(err instanceof Error ? err.message : "模板加载失败");
    }
  }, [routineId, meta, segments, sampleFps, frameCount]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className={`card flex items-center justify-center ${className}`}>
        <span className="text-[12.5px] text-grade-fail">{error}</span>
      </div>
    );
  }

  if (!template) {
    return (
      <div className={`card flex items-center justify-center ${className}`}>
        <span className="text-[12px] text-sub">正在加载模板…</span>
      </div>
    );
  }

  return <ReferencePlayer template={template} autoplay className={className} label="模板回放" />;
}
