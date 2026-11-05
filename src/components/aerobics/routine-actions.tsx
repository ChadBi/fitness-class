"use client";

/**
 * 套路操作按钮（停用）。
 *
 * 停用是软删除：历史训练记录仍然指向这个套路，硬删会被外键挡下来。
 * 所以按钮文案是「停用」而不是「删除」，并且明确告知历史记录会保留。
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function RoutineActions({ routineId, name }: { routineId: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const archive = () => {
    startTransition(async () => {
      setError(null);
      try {
        const res = await fetch(`/api/aerobics/routines/${routineId}`, { method: "DELETE" });
        const json = (await res.json()) as
          | { ok: true; retainedSessions?: number }
          | { ok: false; error: string };
        if (!res.ok || !json.ok) {
          setError("error" in json ? json.error : "停用失败");
          return;
        }
        setConfirming(false);
        router.refresh();
      } catch {
        setError("停用失败，请检查网络");
      }
    });
  };

  if (!confirming) {
    return (
      <button
        type="button"
        className="text-[12px] text-sub hover:text-grade-fail"
        onClick={() => setConfirming(true)}
      >
        停用
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-[11.5px] text-sub">停用「{name}」？历史记录会保留。</span>
      <button
        type="button"
        className="text-[12px] font-semibold text-grade-fail disabled:opacity-50"
        onClick={archive}
        disabled={pending}
      >
        {pending ? "处理中…" : "确认"}
      </button>
      <button
        type="button"
        className="text-[12px] text-sub hover:text-ink"
        onClick={() => setConfirming(false)}
        disabled={pending}
      >
        取消
      </button>
      {error && <span className="text-[11.5px] text-grade-fail">{error}</span>}
    </div>
  );
}
