"use client";

/**
 * 教师端的模板预览：骨架回放 / 示范视频 / 叠加三种视图可切换。
 *
 * 骨架帧按需拉二进制并解码；视频只给地址，由播放器按 Range 流式读取。
 * 骨架与评分用的是同一份模板，教师看到的参照就是学生评分时的基准。
 * 视图、镜像、倍速走 useReferencePrefs，与学生端训练房记住同一套偏好。
 */

import { useCallback, useEffect, useState } from "react";
import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowsLeftRight } from "@phosphor-icons/react/dist/csr/ArrowsLeftRight";
import { MusicNotes } from "@phosphor-icons/react/dist/csr/MusicNotes";
import { Pause } from "@phosphor-icons/react/dist/csr/Pause";
import { Play } from "@phosphor-icons/react/dist/csr/Play";
import { formatClock, segmentAt } from "@/lib/pose/live";
import { decodeTemplate } from "@/lib/pose/template";
import type { RoutineSegment, RoutineTemplate, TemplateMeta } from "@/lib/pose/types";
import { ReferenceViewToggle, useReferencePrefs } from "./reference-controls";
import { ReferencePlayer, type RoutineVideo } from "./reference-player";

export interface RoutinePreviewProps {
  routineId: string;
  meta: TemplateMeta;
  segments: RoutineSegment[];
  sampleFps: number;
  frameCount: number;
  /** 示范视频；没有就是 null */
  video?: RoutineVideo | null;
  /** 是否有示范视频（决定视图切换里「视频 / 叠加」是否可选） */
  hasVideo?: boolean;
  /** 播放画面的尺寸类名 */
  className?: string;
}

const RATES = [0.5, 1] as const;

const ctrlBtn =
  "inline-flex h-8 items-center justify-center gap-1 rounded-btn border px-2.5 text-[12px] font-semibold transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50";
const ctrlIdle = "border-line bg-card text-body hover:border-line-strong hover:text-ink";
const ctrlOn = "border-brand-line bg-brand-soft text-brand";

export function RoutinePreview({
  routineId,
  meta,
  segments,
  sampleFps,
  frameCount,
  video = null,
  hasVideo: hasVideoProp,
  className = "aspect-video w-full",
}: RoutinePreviewProps) {
  const hasVideo = Boolean(video) && hasVideoProp !== false;
  const prefs = useReferencePrefs(hasVideo);

  const [template, setTemplate] = useState<RoutineTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [time, setTime] = useState(0);
  const [seek, setSeek] = useState<{ t: number; key: number } | undefined>(undefined);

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

  const jump = (t: number) => setSeek((prev) => ({ t, key: (prev?.key ?? 0) + 1 }));

  if (error) {
    return (
      <div className={`card flex items-center justify-center ${className}`}>
        <span className="notice-err">{error}</span>
      </div>
    );
  }

  if (!template) {
    return (
      <div className={`card flex flex-col items-center justify-center gap-2 ${className}`}>
        <span
          aria-hidden="true"
          className="h-5 w-5 animate-spin rounded-full border-2 border-brand/25 border-t-brand"
        />
        <span className="text-[12px] text-sub">正在加载模板…</span>
      </div>
    );
  }

  const duration = Math.max(1, template.durationMs);
  const seg = segmentAt(segments, time);
  const view = hasVideo ? prefs.view : "skeleton";

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <ReferenceViewToggle
          value={view}
          onChange={prefs.setView}
          hasVideo={hasVideo}
          tone="page"
        />
        {!hasVideo && <span className="tag border-line bg-well text-sub">仅骨架</span>}
      </div>

      <ReferencePlayer
        template={template}
        playing={playing}
        rate={prefs.rate}
        seek={seek}
        video={video}
        view={view}
        mirror={prefs.mirror}
        sound={prefs.videoSound}
        onTime={setTime}
        className={className}
        label={view === "skeleton" ? "模板回放" : view === "video" ? "真人示范" : "真人 + 骨架"}
        drawStyle="skin"
        bare
      />

      <div className="border-t border-line px-3 pb-2.5 pt-2">
        <input
          type="range"
          min={0}
          max={duration}
          step={100}
          value={Math.min(time, duration)}
          onChange={(e) => {
            const t = Number(e.target.value);
            setTime(t);
            jump(t);
          }}
          aria-label="回放进度"
          aria-valuetext={`${formatClock(time)} / ${formatClock(duration)}`}
          className="block h-1.5 w-full cursor-pointer accent-brand"
        />

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${ctrlBtn} ${playing ? ctrlIdle : ctrlOn} w-8 px-0`}
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "暂停" : "播放"}
            title={playing ? "暂停" : "播放"}
          >
            {playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
          </button>
          <button
            type="button"
            className={`${ctrlBtn} ${ctrlIdle} w-8 px-0`}
            onClick={() => {
              setTime(0);
              jump(0);
            }}
            aria-label="从头播放"
            title="从头播放"
          >
            <ArrowCounterClockwise size={14} weight="bold" />
          </button>

          <span className="num text-[13px] text-ink">
            {formatClock(time)}
            <span className="text-sub"> / {formatClock(duration)}</span>
          </span>
          {seg && (
            <span className="max-w-[12em] truncate text-[11.5px] text-sub" title={seg.name}>
              {seg.name}
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <div role="group" aria-label="播放倍速" className="flex overflow-hidden rounded-btn border border-line">
              {RATES.map((r) => {
                const on = prefs.rate === r;
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={on}
                    onClick={() => prefs.setRate(r)}
                    className={`num h-8 px-2.5 text-[12.5px] transition-colors duration-200 ${
                      on ? "bg-brand-soft text-brand" : "bg-card text-sub hover:text-ink"
                    } ${r !== RATES[0] ? "border-l border-line" : ""}`}
                  >
                    {r}×
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-pressed={prefs.mirror}
              onClick={() => prefs.setMirror(!prefs.mirror)}
              className={`${ctrlBtn} ${prefs.mirror ? ctrlOn : ctrlIdle}`}
              title="左右镜像，便于面对面跟练"
            >
              <ArrowsLeftRight size={14} weight="bold" aria-hidden="true" />
              镜像
            </button>
            {hasVideo && (
              <button
                type="button"
                aria-pressed={prefs.videoSound}
                onClick={() => prefs.setVideoSound(!prefs.videoSound)}
                className={`${ctrlBtn} ${prefs.videoSound ? ctrlOn : ctrlIdle}`}
                title={prefs.videoSound ? "关闭示范视频声音" : "播放示范视频原声"}
                aria-label={prefs.videoSound ? "关闭示范视频声音" : "开启示范视频声音"}
              >
                <MusicNotes size={14} weight="bold" aria-hidden="true" />
                原声
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
