"use client";

/**
 * 共享知识库管理工作台：
 *  - 多文件拖拽 / 分片上传（≤8MB，支持 PDF / DOCX / XLSX / CSV / TXT / MD）
 *  - 显示解析与向量索引状态、支持重试解析 / 重建索引 / 删除
 *  - 教师可给自己的私有文档配置「授权给所带班级」（学生在智能体中可检索）
 *  - 内置混合检索测试框，实时验证召回片段与出处
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { KB_ACCEPT, MAX_KB_BYTES } from "@/lib/kb/types";
import { KbPreviewModal } from "./kb-preview-modal";

export interface KbDocView {
  id: string;
  scope: "PUBLIC" | "TEACHER_PRIVATE";
  fileName: string;
  sizeBytes: number;
  charCount: number;
  status: string;
  parseError: string | null;
  indexStatus: string;
  chunkCount: number;
  indexError: string | null;
  embeddingModel: string | null;
  hasOriginal?: boolean;
  canRetry: boolean;
  linkedBanks: number;
  grantedClassIds: string[];
  /** ADMIN 跨教师管理时展示文档归属 */
  ownerName?: string | null;
  createdAtLabel: string;
}

export interface KbClassOption {
  id: string;
  name: string;
}

interface SearchHitView {
  chunkId: string;
  fileName: string;
  scope: string;
  section: string | null;
  content: string;
  score: number;
  matchType: string;
}

const CHUNK_BYTES = 8 * 1024 * 1024;

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function KbManager({
  role,
  ownDocs,
  publicDocs,
  classes,
  embeddingEnabled,
  embeddingModel,
}: {
  role: "ADMIN" | "TEACHER";
  ownDocs: KbDocView[];
  publicDocs: KbDocView[];
  classes: KbClassOption[];
  embeddingEnabled: boolean;
  embeddingModel: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<Array<{ name: string; state: string; progress: number; error?: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // 班级授权弹窗（仅教师私有文档）
  const [grantDoc, setGrantDoc] = useState<KbDocView | null>(null);
  const [grantDraft, setGrantDraft] = useState<string[]>([]);
  const [savingGrant, setSavingGrant] = useState(false);

  // 文件预览弹窗
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);

  // 检索自检
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<SearchHitView[] | null>(null);

  function patchQueue(idx: number, patch: Partial<{ state: string; progress: number; error?: string }>) {
    setQueue((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  async function uploadOne(file: File, idx: number) {
    try {
      patchQueue(idx, { state: "上传中", progress: 0, error: undefined });
      const createRes = await fetch("/api/kb/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, size: file.size }),
      });
      const created = await createRes.json();
      if (!createRes.ok || !created.ok) throw new Error(created.error ?? "创建上传任务失败");
      const id = created.id as string;

      let offset = 0;
      while (offset < file.size) {
        const buf = await file.slice(offset, Math.min(offset + CHUNK_BYTES, file.size)).arrayBuffer();
        const putRes = await fetch(`/api/kb/documents/${id}?offset=${offset}`, {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream" },
          body: buf,
        });
        const j = await putRes.json();
        if (!putRes.ok || !j.ok) throw new Error(j.error ?? "分片上传失败");
        offset = j.received as number;
        patchQueue(idx, { progress: Math.round((offset / file.size) * 100) });
      }

      patchQueue(idx, { state: "解析与向量化中", progress: 100 });
      const doneRes = await fetch(`/api/kb/documents/${id}?action=complete`, { method: "POST" });
      const done = await doneRes.json();
      if (!doneRes.ok || !done.ok) throw new Error(done.error ?? "解析失败");
      if (done.document?.status === "FAILED") {
        patchQueue(idx, { state: "失败", error: done.document.parseError ?? "解析失败" });
      } else {
        patchQueue(idx, { state: "已入库" });
      }
    } catch (e) {
      patchQueue(idx, { state: "失败", error: e instanceof Error ? e.message : "上传失败" });
    }
  }

  async function startUpload(files: File[]) {
    if (files.length === 0) return;
    const bad = files.find((f) => f.size === 0 || f.size > MAX_KB_BYTES);
    if (bad) {
      setError(`「${bad.name}」超过 50MB 或是空文件`);
      return;
    }
    setUploading(true);
    setError("");
    setNotice("");
    setQueue(files.map((f) => ({ name: f.name, state: "排队中", progress: 0 })));
    try {
      for (let i = 0; i < files.length; i++) {
        await uploadOne(files[i]!, i);
      }
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } finally {
      setUploading(false);
    }
  }

  async function postAction(id: string, action: "retry" | "reindex") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/kb/documents/${id}?action=${action}`, { method: "POST" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "操作失败");
      setNotice(action === "reindex" ? "向量索引已重建" : "重新解析完成");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  }

  async function removeDoc(doc: KbDocView) {
    const warn = doc.linkedBanks > 0 ? `该文档已被 ${doc.linkedBanks} 个题库关联，删除后将自动解除关联（已生成的题目不受影响）。` : "";
    if (!window.confirm(`确定删除「${doc.fileName}」？${warn}`)) return;
    setBusyId(doc.id);
    setError("");
    try {
      const res = await fetch(`/api/kb/documents/${doc.id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setBusyId(null);
    }
  }

  async function saveGrants() {
    if (!grantDoc) return;
    setSavingGrant(true);
    setError("");
    try {
      const res = await fetch(`/api/kb/documents/${grantDoc.id}/grants`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classIds: grantDraft }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "保存授权失败");
      setNotice(`已更新「${grantDoc.fileName}」的班级检索授权（${grantDraft.length} 个班）`);
      setGrantDoc(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存授权失败");
    } finally {
      setSavingGrant(false);
    }
  }

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setError("");
    try {
      const res = await fetch("/api/kb/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery.trim(), limit: 5 }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "检索失败");
      setHits((j.hits ?? []) as SearchHitView[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "检索失败");
    } finally {
      setSearching(false);
    }
  }

  const kw = filter.trim().toLowerCase();
  const visibleOwn = ownDocs.filter((d) => d.fileName.toLowerCase().includes(kw));
  const visiblePublic = publicDocs.filter((d) => d.fileName.toLowerCase().includes(kw));

  return (
    <div className="w-full space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="space-y-0.5">
          <p className="text-[12.5px] font-semibold text-ink">
            {role === "ADMIN" ? "全部知识库文档（公共 + 教师私有）" : "我的知识库（与随堂出题、AI 助手共享）"}
          </p>
          <p className="text-[11px] text-sub">
            {embeddingEnabled
              ? `向量检索已启用（${embeddingModel} · 1024 维 + 关键词混合召回）`
              : "未配置 EMBEDDING_API_KEY，当前使用关键词检索模式"}
            {role === "ADMIN" ? " · 可跨教师查看、维护全部文档并配置班级授权" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            id="kb-upload-files"
            ref={fileRef}
            type="file"
            multiple
            accept={KB_ACCEPT}
            className="hidden"
            disabled={uploading}
            onChange={(e) => void startUpload(Array.from(e.target.files ?? []))}
          />
          <label htmlFor="kb-upload-files" className={`btn ${uploading ? "btn-ghost" : "btn-primary"}`}>
            {uploading ? "上传处理中…" : role === "ADMIN" ? "＋ 上传公共文档" : "＋ 上传私有文档"}
          </label>
        </div>
      </div>

      {queue.length > 0 && (
        <div className="card space-y-2 px-5 py-3.5">
          {queue.map((q, i) => (
            <div key={`${q.name}-${i}`} className="flex items-center justify-between gap-3 text-[12px]">
              <span className="truncate text-ink">{q.name}</span>
              <span className={q.state === "失败" ? "text-grade-fail" : "text-sub"}>
                {q.state}
                {q.state === "上传中" ? ` ${q.progress}%` : ""}
                {q.error ? `（${q.error}）` : ""}
              </span>
            </div>
          ))}
        </div>
      )}

      {notice && <p className="text-[12px] text-grade-excellent">{notice}</p>}
      {error && <p className="text-[12px] text-grade-fail">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <input
            className="input"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="按文件名筛选文档…"
          />

          <section className="card overflow-hidden">
            <div className="border-b border-line px-5 py-3">
              <h2 className="display text-[14px] text-ink">
                {role === "ADMIN" ? `全部文档（${visibleOwn.length}）` : `我的私有文档（${visibleOwn.length}）`}
              </h2>
              <p className="mt-0.5 text-[11px] text-sub">
                支持 PDF / DOCX / XLSX / CSV / TXT / MD，保留源文件供在线预览与下载，并自动切块向量化。
              </p>
            </div>
            <div className="divide-y divide-line">
              {visibleOwn.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12px] text-sub">暂无文档，点击右上角上传。</p>
              ) : (
                visibleOwn.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        className="block max-w-full truncate text-left text-[13px] font-semibold text-ink hover:text-brand"
                        onClick={() => setPreviewDocId(d.id)}
                      >
                        {d.fileName}
                      </button>
                      <p className="mt-0.5 text-[11px] text-sub">
                        {formatSize(d.sizeBytes)} · {d.charCount.toLocaleString()} 字 ·{" "}
                        {d.indexStatus === "READY"
                          ? `${d.chunkCount} 切片${d.embeddingModel ? "（已向量化）" : "（关键词索引）"}`
                          : d.indexStatus === "INDEXING"
                          ? "索引中…"
                          : d.indexStatus === "FAILED"
                          ? "索引失败"
                          : "待索引"}
                        {d.linkedBanks > 0 ? ` · 关联 ${d.linkedBanks} 个题库` : ""}
                        {role === "ADMIN" && d.ownerName ? ` · 上传人：${d.ownerName}` : ""}
                        {d.scope === "TEACHER_PRIVATE" && d.grantedClassIds.length > 0
                          ? ` · 已授权 ${d.grantedClassIds.length} 个班`
                          : ""}
                        {" · "}
                        {d.createdAtLabel}
                      </p>
                      {d.parseError && <p className="mt-1 text-[11px] text-grade-fail">{d.parseError}</p>}
                      {d.indexError && <p className="mt-1 text-[11px] text-grade-pass">{d.indexError}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => setPreviewDocId(d.id)}
                      >
                        预览
                      </button>
                      {d.scope === "TEACHER_PRIVATE" && d.status === "PARSED" && classes.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setGrantDoc(d);
                            setGrantDraft(d.grantedClassIds);
                          }}
                        >
                          班级授权
                        </button>
                      )}
                      {d.status === "PARSED" && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busyId === d.id}
                          onClick={() => void postAction(d.id, "reindex")}
                        >
                          重建索引
                        </button>
                      )}
                      {d.status === "FAILED" && d.canRetry && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busyId === d.id}
                          onClick={() => void postAction(d.id, "retry")}
                        >
                          重试解析
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busyId === d.id}
                        onClick={() => void removeDoc(d)}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {role === "TEACHER" && (
            <section className="card overflow-hidden">
              <div className="border-b border-line px-5 py-3">
                <h2 className="display text-[14px] text-ink">学校公共知识库（{visiblePublic.length}）</h2>
                <p className="mt-0.5 text-[11px] text-sub">由管理员维护，可直接用于题库出题与 AI 助手检索。</p>
              </div>
              <div className="divide-y divide-line">
                {visiblePublic.length === 0 ? (
                  <p className="px-5 py-6 text-center text-[12px] text-sub">暂无公共知识库文档。</p>
                ) : (
                  visiblePublic.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          className="block max-w-full truncate text-left text-[13px] font-semibold text-ink hover:text-brand"
                          onClick={() => setPreviewDocId(d.id)}
                        >
                          {d.fileName}
                        </button>
                        <p className="mt-0.5 text-[11px] text-sub">
                          {formatSize(d.sizeBytes)} · {d.charCount.toLocaleString()} 字 · {d.chunkCount} 切片 · {d.createdAtLabel}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setPreviewDocId(d.id)}
                        >
                          预览
                        </button>
                        <span className="tag">公共</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </div>

        <section className="card h-fit space-y-3 px-5 py-4">
          <div>
            <h2 className="display text-[14px] text-ink">知识库检索自检</h2>
            <p className="mt-0.5 text-[11px] text-sub">测试当前角色可见范围内的向量 + 关键词混合召回效果。</p>
          </div>
          <form onSubmit={runSearch} className="flex gap-2">
            <input
              className="input flex-1"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="输入关键词或问题…"
            />
            <button type="submit" className="btn btn-primary shrink-0" disabled={searching}>
              {searching ? "检索中…" : "检索"}
            </button>
          </form>
          {hits && (
            <div className="space-y-2.5 pt-1">
              {hits.length === 0 ? (
                <p className="text-[11.5px] text-sub">没有匹配的知识片段。</p>
              ) : (
                hits.map((h) => (
                  <div key={h.chunkId} className="rounded-btn border border-line bg-well/50 p-3 text-[11.5px]">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-ink">{h.fileName}</span>
                      <span className="tag shrink-0">{h.matchType}</span>
                    </div>
                    {h.section && <p className="mb-1 text-[10.5px] text-brand">{h.section}</p>}
                    <p className="line-clamp-4 whitespace-pre-wrap leading-relaxed text-body">{h.content}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {grantDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4" onClick={() => setGrantDoc(null)}>
          <div className="card w-full max-w-md space-y-4 p-5" onClick={(e) => e.stopPropagation()}>
            <div>
              <h3 className="display text-[15px] text-ink">班级检索授权</h3>
              <p className="mt-1 text-[11.5px] text-sub">
                勾选允许在学生 AI 助手中检索「{grantDoc.fileName}」的班级：
              </p>
            </div>
            <div className="max-h-60 divide-y divide-line overflow-y-auto rounded-btn border border-line">
              {classes.map((c) => {
                const checked = grantDraft.includes(c.id);
                return (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-[12.5px] text-ink hover:bg-well/60">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setGrantDraft((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                    />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setGrantDoc(null)}>
                取消
              </button>
              <button type="button" className="btn btn-primary" disabled={savingGrant} onClick={() => void saveGrants()}>
                {savingGrant ? "保存中…" : "保存授权"}
              </button>
            </div>
          </div>
        </div>
      )}

      <KbPreviewModal docId={previewDocId} onClose={() => setPreviewDocId(null)} />
    </div>
  );
}
