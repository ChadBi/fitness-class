"use client";

/**
 * 题库的资料关联选择器。
 * 收起态只展示已关联的胶囊；点「管理」打开居中弹窗做搜索 + 多选，
 * 资料再多也只是弹窗内部滚动，不会把页面撑长。
 */
import Link from "next/link";
import { useEffect, useState } from "react";

export interface PickerMaterial {
  id: string;
  fileName: string;
  charCount: number;
  scope?: "PUBLIC" | "TEACHER_PRIVATE";
}

function FileIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

function XIcon({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function MaterialPicker({
  materials,
  selected,
  saving,
  onSave,
}: {
  materials: PickerMaterial[];
  selected: string[];
  saving: boolean;
  onSave: (ids: string[]) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>(selected);

  // 外部保存成功后同步草稿；关闭时丢弃未保存的改动
  useEffect(() => {
    if (!open) setDraft(selected);
  }, [selected, open]);

  // 打开时锁背景滚动，Esc 关闭
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setQuery("");
        setDraft(selected);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, selected]);

  const byId = new Map(materials.map((m) => [m.id, m]));
  const linked = selected.map((id) => byId.get(id)).filter((m): m is PickerMaterial => !!m);
  const keyword = query.trim().toLowerCase();
  const visible = keyword ? materials.filter((m) => m.fileName.toLowerCase().includes(keyword)) : materials;

  const dirty = draft.length !== selected.length || draft.some((id) => !selected.includes(id));

  function toggle(id: string) {
    setDraft((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function close() {
    setOpen(false);
    setQuery("");
    setDraft(selected);
  }

  async function save() {
    const ok = await onSave(draft);
    if (ok) {
      setOpen(false);
      setQuery("");
    }
  }

  async function remove(id: string) {
    await onSave(selected.filter((x) => x !== id));
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex items-start justify-between gap-3 px-5 py-3.5">
        <div>
          <h2 className="display text-[14.5px] text-ink">关联资料</h2>
          <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
            已关联 {selected.length} 份 · 共 {materials.length} 份可用；增删只影响之后出的题。
          </p>
        </div>
        <button type="button" className="btn btn-ghost shrink-0" onClick={() => setOpen(true)}>
          {selected.length > 0 ? "管理" : "选择资料"}
        </button>
      </div>

      <div className="px-5 pb-4">
        {linked.length === 0 ? (
          <div className="flex flex-wrap items-center justify-center gap-3 rounded-btn border border-dashed border-line px-4 py-3.5 text-[12px] text-sub">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 font-medium text-ink transition-colors hover:text-brand"
              onClick={() => setOpen(true)}
            >
              <span className="text-[14px] leading-none">＋</span>
              从知识库中选择要关联的文档
            </button>
            <span className="text-line">·</span>
            <Link href="/teacher/kb" className="text-brand hover:underline">
              前往知识库上传文档 →
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {linked.map((m) => (
              <span
                key={m.id}
                className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-well/60 py-1 pl-2.5 pr-1.5 text-[12px] text-body transition-colors hover:bg-well"
              >
                <span className="text-sub">
                  <FileIcon />
                </span>
                <span className="max-w-[220px] truncate" title={m.fileName}>{m.fileName}</span>
                {m.scope && (
                  <span className="shrink-0 rounded bg-well px-1 py-0.5 text-[9.5px] text-sub">
                    {m.scope === "PUBLIC" ? "公共" : "私有"}
                  </span>
                )}
                <span className="shrink-0 text-[10.5px] tabular-nums text-sub">
                  {m.charCount.toLocaleString()} 字
                </span>
                <button
                  type="button"
                  className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-sub opacity-60 transition-colors hover:bg-line hover:text-ink group-hover:opacity-100"
                  onClick={() => void remove(m.id)}
                  disabled={saving}
                  title="移除关联"
                  aria-label={`移除 ${m.fileName}`}
                >
                  <XIcon />
                </button>
              </span>
            ))}
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2.5 py-1 text-[11.5px] text-sub transition-colors hover:border-brand/40 hover:text-brand"
              onClick={() => setOpen(true)}
            >
              ＋ 添加
            </button>
          </div>
        )}
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4 py-6"
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label="选择关联资料"
        >
          <div
            className="card flex h-[min(560px,80vh)] w-full max-w-lg flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="display text-[15px] text-ink">关联资料</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                  已选 {draft.length} 份 · 共 {materials.length} 份可用
                </p>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sub transition-colors hover:bg-well hover:text-ink"
                onClick={close}
                aria-label="关闭"
              >
                <XIcon size={14} />
              </button>
            </div>

            <div className="flex items-center gap-2 border-b border-line bg-well/40 px-4 py-2 text-sub">
              <SearchIcon />
              <input
                className="w-full bg-transparent text-[12px] text-ink outline-none placeholder:text-sub"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索资料文件名"
                aria-label="搜索资料"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  className="shrink-0 rounded-full p-1 text-sub hover:text-ink"
                  onClick={() => setQuery("")}
                  aria-label="清空搜索"
                >
                  <XIcon />
                </button>
              )}
            </div>

            <div className="min-h-[140px] flex-1 divide-y divide-line overflow-y-auto">
              {visible.length === 0 ? (
                <div className="px-4 py-10 text-center text-[11.5px] text-sub">
                  <p>{materials.length === 0 ? "知识库中还没有已解析的文档。" : "没有匹配的资料"}</p>
                  {materials.length === 0 && (
                    <Link href="/teacher/kb" className="mt-2 inline-block font-semibold text-brand hover:underline">
                      前往知识库上传文档 →
                    </Link>
                  )}
                </div>
              ) : (
                visible.map((m) => {
                  const checked = draft.includes(m.id);
                  const wasLinked = selected.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex cursor-pointer items-center gap-2.5 border-l-2 px-4 py-2.5 text-[12px] transition-colors ${
                        checked ? "border-brand bg-brand/[0.04]" : "border-transparent hover:bg-well/60"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(m.id)}
                        className="h-3.5 w-3.5 shrink-0 accent-brand"
                      />
                      <span className="min-w-0 flex-1 truncate text-ink" title={m.fileName}>
                        {m.fileName}
                      </span>
                      {m.scope && (
                        <span className="shrink-0 rounded bg-well px-1.5 py-0.5 text-[10px] text-sub">
                          {m.scope === "PUBLIC" ? "公共" : "私有"}
                        </span>
                      )}
                      <span className="shrink-0 text-[10.5px] tabular-nums text-sub">
                        {m.charCount.toLocaleString()} 字
                      </span>
                      {wasLinked && (
                        <span className="shrink-0 rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-medium text-brand">
                          已关联
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line bg-well/30 px-4 py-3">
              <div className="flex items-center gap-3 text-[11px] text-sub">
                <span>已选 {draft.length} 份</span>
                <Link href="/teacher/kb" className="text-brand hover:underline">
                  管理知识库
                </Link>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-btn border border-line px-3 py-1.5 text-[11.5px] text-body transition-colors hover:bg-well"
                  onClick={close}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="rounded-btn bg-brand px-3 py-1.5 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
                  onClick={() => void save()}
                  disabled={!dirty || saving}
                >
                  {saving ? "保存中…" : "保存关联"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
