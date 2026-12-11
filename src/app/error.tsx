"use client";

import { useEffect } from "react";
import Link from "next/link";
import { WarningOctagon } from "@phosphor-icons/react/dist/csr/WarningOctagon";
import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { House } from "@phosphor-icons/react/dist/csr/House";

/** 细网格纹理 + 主色径向光晕：与 403 / 404 页同一套状态页背景 */
const GRID_STYLE: React.CSSProperties = {
  backgroundImage:
    "linear-gradient(rgb(var(--c-line) / 0.7) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--c-line) / 0.7) 1px, transparent 1px)",
  backgroundSize: "44px 44px",
  backgroundPosition: "center center",
  maskImage: "radial-gradient(ellipse 58% 52% at 50% 44%, #000 25%, transparent 78%)",
  WebkitMaskImage: "radial-gradient(ellipse 58% 52% at 50% 44%, #000 25%, transparent 78%)",
};

const GLOW_STYLE: React.CSSProperties = {
  background: "radial-gradient(closest-side, rgb(var(--c-glow) / 0.2), transparent)",
};

/**
 * 全局错误边界
 *
 * 线上出 500 时用户至少看到一个能操作的页面，而不是白屏。
 * 错误详情打到服务端日志（docker logs 里 grep "[client-error]" 就能找到），
 * 前端只给一个可以复制的错误编号，方便老师反馈时说清楚是哪一次。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // digest 是 Next 给服务端错误的短哈希，用户报这个号就能在日志里定位
    console.error("[client-error]", error.digest ?? "-", error.message);
  }, [error]);

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 print:hidden" style={GRID_STYLE} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[42%] h-[440px] w-[640px] max-w-[140vw] -translate-x-1/2 -translate-y-1/2 print:hidden"
        style={GLOW_STYLE}
      />

      <div className="reveal relative w-full max-w-[440px] text-center">
        <span className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-btn border border-grade-line-fail bg-grade-soft-fail text-grade-fail shadow-card">
          <WarningOctagon size={18} weight="bold" aria-hidden="true" />
        </span>

        <p
          aria-hidden="true"
          className="display-brand select-none bg-gradient-to-b from-ink via-ink/80 to-ink/20 bg-clip-text text-[124px] leading-[0.9] text-transparent drop-shadow-[0_12px_40px_rgb(var(--c-fail)/0.25)] sm:text-[152px]"
        >
          500
        </p>
        <div aria-hidden="true" className="mx-auto mb-6 mt-4 h-px w-28 bg-gradient-to-r from-transparent via-grade-fail/60 to-transparent" />

        <h1 className="display text-[20px] text-ink">页面出错了</h1>
        <p className="mx-auto mt-2.5 max-w-[340px] text-[12.5px] leading-relaxed text-sub">
          这不影响已保存的成绩。可以先重试；如果一直这样，把下面的编号告诉管理员。
        </p>

        {error.digest && (
          <p className="mx-auto mt-4 inline-flex items-center gap-2 rounded-btn border border-line bg-well/80 px-3 py-1.5 font-mono text-[11px] text-sub">
            <span className="h-1.5 w-1.5 rounded-full bg-grade-fail" aria-hidden="true" />
            <span className="select-all text-ink">{error.digest}</span>
          </p>
        )}

        <div className="mt-7 flex justify-center gap-2">
          <button onClick={reset} className="btn-primary px-5">
            <ArrowCounterClockwise size={14} weight="bold" aria-hidden="true" />
            重试
          </button>
          <Link href="/" className="btn-ghost px-5">
            <House size={14} weight="bold" aria-hidden="true" />
            回到首页
          </Link>
        </div>
      </div>
    </div>
  );
}
