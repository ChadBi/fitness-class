"use client";

/**
 * 模型加载状态面板。
 *
 * 加载一个 13MB 的 wasm 加 5.5MB 的模型，在校园网上可能要十几秒。
 * 这段时间必须让用户看见「在做什么、卡在哪一步」，否则会被当成页面坏了。
 * 失败时给出具体原因和重试按钮，而不是一个红叉。
 */

import type { LoadProgress } from "@/lib/pose/runtime";

export interface ModelGateProps {
  progress: LoadProgress | null;
  error: string | null;
  onRetry?: () => void;
  /** GPU 回退到 CPU 时的提示 */
  delegateNote?: string | null;
}

const STEPS: { key: LoadProgress["stage"]; label: string }[] = [
  { key: "wasm", label: "推理运行时" },
  { key: "model", label: "姿态模型" },
  { key: "warmup", label: "预热" },
  { key: "ready", label: "就绪" },
];

const ORDER: Record<string, number> = {
  idle: -1,
  wasm: 0,
  model: 1,
  warmup: 2,
  ready: 3,
  failed: -1,
};

export function ModelGate({ progress, error, onRetry, delegateNote }: ModelGateProps) {
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-grade-line-fail bg-grade-soft-fail text-grade-fail"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M12 7v6M12 16.5v.01" />
          </svg>
        </span>
        <div className="text-[13px] font-semibold text-grade-fail">姿态模型加载失败</div>
        <p className="max-w-[420px] text-[12.5px] leading-relaxed text-body">{error}</p>
        {onRetry && (
          <button type="button" className="btn-ghost" onClick={onRetry}>
            重试
          </button>
        )}
        <p className="max-w-[420px] text-[11.5px] leading-relaxed text-sub">
          若持续失败，请检查网络或静态资源地址配置（NEXT_PUBLIC_POSE_ASSET_BASE_URL）。
        </p>
      </div>
    );
  }

  const current = ORDER[progress?.stage ?? "idle"] ?? -1;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-6">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-brand/25 border-t-brand motion-reduce:animate-none"
        />
        {progress?.message ?? "正在准备姿态识别…"}
      </div>

      <ol className="flex flex-wrap items-center justify-center gap-1.5">
        {STEPS.map((s, i) => {
          const done = current > i;
          const active = current === i;
          return (
            <li key={s.key} className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-[color,background-color,border-color,box-shadow] duration-300 ${
                  done
                    ? "border-brand-line bg-brand-soft text-brand"
                    : active
                      ? "border-transparent bg-brand-dark text-white shadow-glow"
                      : "border-line bg-well text-sub"
                }`}
              >
                {done && (
                  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
                {s.label}
              </span>
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`h-px w-3 transition-colors duration-300 ${done ? "bg-brand-line" : "bg-line-strong"}`}
                />
              )}
            </li>
          );
        })}
      </ol>

      <div className="h-1.5 w-56 overflow-hidden rounded-full bg-well ring-1 ring-inset ring-line">
        <div
          className="h-full rounded-full bg-gradient-to-r from-brand-dark to-brand shadow-[0_0_10px_rgb(var(--c-glow)/0.6)] transition-[width] duration-500 ease-out"
          style={{ width: `${Math.max(6, ((current + 1) / STEPS.length) * 100)}%` }}
        />
      </div>

      {delegateNote && (
        <p className="max-w-[420px] text-center text-[11.5px] text-sub">{delegateNote}</p>
      )}
    </div>
  );
}
