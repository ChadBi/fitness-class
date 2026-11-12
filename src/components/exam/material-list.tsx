"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export interface MaterialItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  charCount: number;
  status: string;
  parseError: string | null;
  /** 服务端按固定时区格式化好的时间，避免 SSR 与浏览器时区不一致 */
  createdAtLabel: string;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  PARSED: { label: "已解析", cls: "text-grade-excellent" },
  UPLOADING: { label: "上传中", cls: "text-sub" },
  FAILED: { label: "解析失败", cls: "text-grade-fail" },
};

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function MaterialList({ items }: { items: MaterialItem[] }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function remove(id: string) {
    if (!window.confirm("确定删除这份资料？已生成的题目不会受影响。")) return;
    setDeleting(id);
    setError("");
    try {
      const res = await fetch(`/api/exam/materials/${id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="card divide-y divide-line">
      {items.map((m) => {
        const s = STATUS[m.status] ?? { label: m.status, cls: "text-sub" };
        return (
          <div key={m.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-ink">{m.fileName}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                {formatSize(m.sizeBytes)} ·{" "}
                {m.charCount > 0 ? `${m.charCount.toLocaleString()} 字` : "尚未解析"} ·{" "}
                {m.createdAtLabel}
              </p>
              {m.status === "FAILED" && m.parseError && (
                <p className="mt-1 text-[11px] leading-relaxed text-grade-fail">{m.parseError}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className={`text-[11.5px] font-semibold ${s.cls}`}>{s.label}</span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => remove(m.id)}
                disabled={deleting === m.id}
              >
                {deleting === m.id ? "删除中…" : "删除"}
              </button>
            </div>
          </div>
        );
      })}
      {error && <p className="px-5 py-3 text-[11.5px] text-grade-fail">{error}</p>}
    </div>
  );
}
