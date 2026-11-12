"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ExamActions({ id, status, title }: { id: string; status: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function act(action: "publish" | "close") {
    if (action === "close" && !window.confirm(`结束「${title}」？未交卷的学生会按已保存答案自动提交。`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/exam/exams/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "操作失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  if (status !== "DRAFT" && status !== "PUBLISHED") return null;

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-2">
        {status === "DRAFT" && (
          <button type="button" className="btn btn-primary" onClick={() => void act("publish")} disabled={busy}>
            发布
          </button>
        )}
        {status === "PUBLISHED" && (
          <button type="button" className="btn btn-ghost" onClick={() => void act("close")} disabled={busy}>
            结束考试
          </button>
        )}
      </div>
      {error && <span className="text-[10.5px] text-grade-fail">{error}</span>}
    </div>
  );
}
