"use client";

/**
 * 套路操作按钮（停用 / 删除示范视频）。
 *
 * 停用是软删除：历史训练记录仍然指向这个套路，硬删会被外键挡下来。
 * 所以按钮文案是「停用」而不是「删除」，并且明确告知历史记录会保留。
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function RoutineActions({
  routineId,
  name,
  canArchive = true,
}: {
  routineId: string;
  name: string;
  /** TEACHER 仅本人创建；ADMIN 不限。默认值兼容旧调用。 */
  canArchive?: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!canArchive) {
    return <span className="text-[11px] text-sub">—</span>;
  }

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

/**
 * 删除示范视频。
 *
 * 只删视频文件，骨架模板和历史训练记录都不动；删完学生端自动回到「仅骨架」。
 * 与停用一样走两步确认，不用 window.confirm——那个弹窗在全屏 / 投影时很突兀。
 */
export function DeleteVideoButton({ routineId }: { routineId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const remove = () => {
    startTransition(async () => {
      setError(null);
      try {
        const res = await fetch(`/api/aerobics/routines/${routineId}/video`, { method: "DELETE" });
        const json = (await res.json().catch(() => null)) as
          | { ok: true }
          | { ok: false; error: string }
          | null;
        if (!res.ok || !json || !json.ok) {
          setError(json && "error" in json ? json.error : `删除失败（HTTP ${res.status}）`);
          return;
        }
        setConfirming(false);
        router.refresh();
      } catch {
        setError("删除失败，请检查网络");
      }
    });
  };

  if (!confirming) {
    return (
      <button
        type="button"
        className="btn-ghost px-3 py-1.5 text-[12px] hover:border-grade-line-fail hover:text-grade-fail"
        onClick={() => setConfirming(true)}
      >
        删除示范视频
      </button>
    );
  }

  return (
    <div className="notice-err flex-wrap items-center py-2 text-[12px] font-normal">
      <span className="text-body">删除后学生只能看骨架，评分模板不受影响。确定删除？</span>
      <span className="ml-auto flex items-center gap-3">
        <button
          type="button"
          className="text-[12px] font-semibold text-grade-fail disabled:opacity-50"
          onClick={remove}
          disabled={pending}
        >
          {pending ? "删除中…" : "确认删除"}
        </button>
        <button
          type="button"
          className="text-[12px] text-sub hover:text-ink disabled:opacity-50"
          onClick={() => setConfirming(false)}
          disabled={pending}
        >
          取消
        </button>
      </span>
      {error && (
        <span role="alert" className="basis-full text-[11.5px] text-grade-fail">
          {error}
        </span>
      )}
    </div>
  );
}
