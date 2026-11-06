"use client";

/**
 * 标准动作的观看偏好：视图（骨架 / 真人 / 叠加）、镜像、倍速、提示音。
 * 存在 localStorage，换套路、刷新页面都保留；没有视频的套路强制骨架视图（不覆盖已存的偏好）。
 */

import { useCallback, useEffect, useState } from "react";
import type { ReferenceView } from "./reference-player";

const KEY = "aerobics.prefs.v1";

interface Stored {
  view?: ReferenceView;
  mirror?: boolean;
  rate?: number;
  /** 训练提示音（倒计时/开始/段落切换） */
  sound?: boolean;
  /** 示范视频自带的声音 */
  videoSound?: boolean;
}

function read(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : {};
  } catch {
    return {};
  }
}

function write(patch: Stored): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
  } catch {
    /* 隐私模式写不进去，忽略 */
  }
}

export function useReferencePrefs(hasVideo: boolean) {
  // SSR 与首帧用确定的默认值，挂载后再读 localStorage，避免水合不一致
  const [stored, setStored] = useState<Stored>({});
  useEffect(() => setStored(read()), []);

  const preferred: ReferenceView = stored.view ?? (hasVideo ? "video" : "skeleton");
  const view: ReferenceView = hasVideo ? preferred : "skeleton";

  const update = useCallback((patch: Stored) => {
    write(patch);
    setStored((s) => ({ ...s, ...patch }));
  }, []);

  return {
    view,
    setView: useCallback((v: ReferenceView) => update({ view: v }), [update]),
    mirror: stored.mirror ?? false,
    setMirror: useCallback((v: boolean) => update({ mirror: v }), [update]),
    rate: stored.rate === 0.5 ? 0.5 : 1,
    setRate: useCallback((v: number) => update({ rate: v === 0.5 ? 0.5 : 1 }), [update]),
    sound: stored.sound ?? true,
    setSound: useCallback((v: boolean) => update({ sound: v }), [update]),
    /** 默认开启；浏览器不允许有声自动播放，首次点击后才会真的出声 */
    videoSound: stored.videoSound ?? true,
    setVideoSound: useCallback((v: boolean) => update({ videoSound: v }), [update]),
  };
}

const VIEWS: { value: ReferenceView; label: string; needsVideo: boolean }[] = [
  { value: "skeleton", label: "骨架", needsVideo: false },
  { value: "video", label: "真人", needsVideo: true },
  { value: "overlay", label: "叠加", needsVideo: true },
];

export function ReferenceViewToggle({
  value,
  onChange,
  hasVideo,
  tone = "stage",
}: {
  value: ReferenceView;
  onChange: (v: ReferenceView) => void;
  hasVideo: boolean;
  tone?: "stage" | "page";
}) {
  const shell =
    tone === "stage"
      ? "border-white/12 bg-black/45 backdrop-blur-md"
      : "border-line bg-well";
  const idle = tone === "stage" ? "text-white/70 hover:text-white" : "text-sub hover:text-ink";
  const active =
    tone === "stage"
      ? "bg-white/15 text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18),0_0_14px_-4px_rgb(var(--c-glow)/0.8)]"
      : "bg-card text-ink shadow-card ring-1 ring-brand-line";

  return (
    <div
      role="radiogroup"
      aria-label="标准动作显示方式"
      className={`inline-flex items-center gap-0.5 rounded-full border p-[3px] ${shell}`}
    >
      {VIEWS.map((v) => {
        const disabled = v.needsVideo && !hasVideo;
        const on = value === v.value;
        return (
          <button
            key={v.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            title={disabled ? "该套路录制时未保存视频，只能看骨架" : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onChange(v.value);
            }}
            className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-35 ${
              on ? active : idle
            }`}
          >
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
