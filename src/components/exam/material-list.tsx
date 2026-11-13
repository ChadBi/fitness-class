"use client";

/** 资料列表：搜索、解析失败重试、删除。原件解析成功后已删，不提供下载。 */
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface MaterialItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  charCount: number;
  status: string;
  parseError: string | null;
  /** 被多少个题库关联 */
  linkedBanks: number;
  /** 解析失败时是否还留着原件，可以重试解析 */
  canRetry: boolean;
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
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const visible = items.filter((m) => m.fileName.toLowerCase().includes(query.trim().toLowerCase()));

  async function retry(id: string) {
    setBusy(id);
    setError("");
    try {
      const res = await fetch(`/api/exam/materials/${id}?action=retry`, { method: "POST" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "重试失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "重试失败");
    } finally {
      setBusy(null);
    }
  }

  async function remove(m: MaterialItem) {
    const extra = m.linkedBanks > 0 ? `它已被 ${m.linkedBanks} 个题库关联，关联会自动解除，已生成的题目不受影响。` : "";
    if (!window.confirm(`确定删除「${m.fileName}」？${extra}`)) return;
    setBusy(m.id);
    setError("");
    try {
      const res = await fetch(`/api/exam/materials/${m.id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <input
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索资料文件名"
        aria-label="搜索资料"
      />

      <div className="card divide-y divide-line">
        {visible.length === 0 ? (
          <p className="px-5 py-6 text-center text-[12px] text-sub">
            {items.length === 0 ? "还没有资料，先在上面上传。" : "没有匹配的资料"}
          </p>
        ) : (
          visible.map((m) => {
            const s = STATUS[m.status] ?? { label: m.status, cls: "text-sub" };
            return (
              <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-semibold text-ink">{m.fileName}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    {formatSize(m.sizeBytes)} ·{" "}
                    {m.charCount > 0 ? `${m.charCount.toLocaleString()} 字` : "尚未解析"} ·{" "}
                    {m.linkedBanks > 0 ? `关联 ${m.linkedBanks} 个题库 · ` : ""}
                    {m.createdAtLabel}
                  </p>
                  {m.status === "FAILED" && m.parseError && (
                    <p className="mt-1 text-[11px] leading-relaxed text-grade-fail">{m.parseError}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`text-[11.5px] font-semibold ${s.cls}`}>{s.label}</span>
                  {m.status === "FAILED" && m.canRetry && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void retry(m.id)}
                      disabled={busy === m.id}
                    >
                      {busy === m.id ? "处理中…" : "重试解析"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => void remove(m)}
                    disabled={busy === m.id}
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
      {error && <p className="px-1 text-[11.5px] text-grade-fail">{error}</p>}
    </div>
  );
}
