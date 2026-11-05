"use client";

import { useEffect } from "react";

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
    <div className="flex min-h-screen items-center justify-center px-5">
      <div className="card w-full max-w-[420px] p-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] border border-grade-line-fail bg-grade-soft-fail text-[16px] text-grade-fail">
          !
        </div>
        <h1 className="display text-[16px] text-ink">页面出错了</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-sub">
          这不影响已保存的成绩。可以先重试；如果一直这样，把下面的编号告诉管理员。
        </p>

        {error.digest && (
          <p className="mt-3 rounded-[4px] border border-line bg-well px-2 py-1.5 font-mono text-[11px] text-sub">
            {error.digest}
          </p>
        )}

        <div className="mt-5 flex justify-center gap-2">
          <button onClick={reset} className="btn-primary px-4 py-2 text-[12.5px]">
            重试
          </button>
          <a href="/" className="btn-ghost px-4 py-2 text-[12.5px]">
            回到首页
          </a>
        </div>
      </div>
    </div>
  );
}
