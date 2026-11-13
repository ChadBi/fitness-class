"use client";

/**
 * 题库的资料关联选择器。
 * 收起态只展示已关联的胶囊，点「管理」才展开搜索 + 多选面板，
 * 避免同一批资料在标签和勾选列表里重复出现两遍。
 */
import { useEffect, useState } from "react";

export interface PickerMaterial {
  id: string;
  fileName: string;
  charCount: number;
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

function XIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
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

  // 外部保存成功后同步草稿；收起时丢弃未保存的改动
  useEffect(() => {
    if (!open) setDraft(selected);
  }, [selected, open]);

  const byId = new Map(materials.map((m) => [m.id, m]));
  const linked = selected.map((id) => byId.get(id)).filter((m): m is PickerMaterial => !!m);
  const keyword = query.trim().toLowerCase();
  const visible = keyword ? materials.filter((m) => m.fileName.toLowerCase().includes(keyword)) : materials;

  const dirty =
    draft.length !== selected.length || draft.some((id) => !selected.includes(id));

  function toggle(id: string) {
    setDraft((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function save() {
    const ok = await onSave(draft);
    if (ok) {
      setOpen(false);
      setQuery("");
    }
  }

  function close() {
    setOpen(false);
    setQuery("");
    setDraft(selected);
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
        <button
          type="button"
          className="btn btn-ghost shrink-0"
          onClick={() => (open ? close() : setOpen(true))}
        >
          {open ? "收起" : selected.length > 0 ? "管理" : "选择资料"}
        </button>
      </div>

      <div className="px-5 pb-4">
        {open ? (
          <div className="overflow-hidden rounded-btn border border-line">
            <div className="flex items-center gap-2 border-b border-line bg-well/50 px-3 py-2 text-sub">
              <SearchIcon />
              <input
                className="w-full bg-transparent text-[12px] text-ink outline-none placeholder:text-sub"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索资料文件名"
                aria-label="搜索资料"
                autoFocus
              />
              <span className="shrink-0 text-[10.5px] tabular-nums">已选 {draft.length}</span>
            </div>

            <div className="max-h-56 divide-y divide-line overflow-y-auto">
              {visible.length === 0 ? (
                <p className="px-3 py-6 text-center text-[11.5px] text-sub">
                  {materials.length === 0 ? "还没有已解析的资料，请回工作台上传。" : "没有匹配的资料"}
                </p>
              ) : (
                visible.map((m) => {
                  const checked = draft.includes(m.id);
                  const wasLinked = selected.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`flex cursor-pointer items-center gap-2.5 border-l-2 px-3 py-2.5 text-[12px] transition-colors ${
                        checked
                          ? "border-brand bg-brand/[0.04]"
                          : "border-transparent hover:bg-well/60"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(m.id)}
                        className="h-3.5 w-3.5 shrink-0 accent-brand"
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">{m.fileName}</span>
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

            <div className="flex items-center justify-between gap-3 border-t border-line bg-well/40 px-3 py-2">
              <span className="text-[11px] text-sub">已选 {draft.length} 份</span>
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
        ) : linked.length === 0 ? (
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-btn border border-dashed border-line px-4 py-3.5 text-[12px] text-sub transition-colors hover:border-brand/40 hover:text-brand"
            onClick={() => setOpen(true)}
          >
            <span className="text-[14px] leading-none">＋</span>
            从我的资料中选择要关联的资料
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {linked.map((m) => (
              <span
                key={m.id}
                className="group inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-well/60 py-1 pl-2.5 pr-1.5 text-[12px] text-body transition-colors hover:border-line hover:bg-well"
              >
                <span className="text-sub">
                  <FileIcon />
                </span>
                <span className="max-w-[220px] truncate">{m.fileName}</span>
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
    </section>
  );
}
