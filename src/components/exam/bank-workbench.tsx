"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface BankItem {
  id: string;
  title: string;
  draft: number;
  published: number;
  retired: number;
  createdAtLabel: string;
}

export interface BankMaterialOption {
  id: string;
  fileName: string;
  charCount: number;
}

export interface BankClassOption {
  id: string;
  name: string;
}

export function BankWorkbench({
  banks,
  materials,
  classes,
}: {
  banks: BankItem[];
  materials: BankMaterialOption[];
  classes: BankClassOption[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function create() {
    if (!title.trim()) {
      setError("请填写题库名称");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/exam/banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          ...(materialId ? { materialId } : {}),
          ...(classId ? { classId } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "创建失败");
      // push 到新路由本身就会取新数据；紧跟 refresh 会打断导航，停回列表页
      router.push(`/teacher/exam/banks/${j.bank.id as string}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败");
      setBusy(false);
    }
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`确定删除题库「${name}」？其中的题目会一并删除。`)) return;
    setDeleting(id);
    setError("");
    try {
      const res = await fetch(`/api/exam/banks/${id}`, { method: "DELETE" });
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
    <div className="space-y-5">
      <div className="card overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <h2 className="display text-[14.5px] text-ink">新建题库</h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-sub">
            题库归你自己所有，可以发布到你带的任意班级；关联一份已解析的资料，之后就能直接由它出题。
          </p>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="bank-title">
                题库名称
              </label>
              <input
                id="bank-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="如：第一单元测验"
                disabled={busy}
              />
            </div>
            <div>
              <label className="label" htmlFor="bank-material">
                关联资料（可选）
              </label>
              <select
                id="bank-material"
                className="input"
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                disabled={busy}
              >
                <option value="">暂不关联</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fileName}（{m.charCount.toLocaleString()} 字）
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="bank-class">
                归档班级（可选）
              </label>
              <select
                id="bank-class"
                className="input"
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                disabled={busy}
              >
                <option value="">不指定</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
              {busy ? "创建中…" : "创建题库"}
            </button>
            {materials.length === 0 && (
              <span className="text-[11px] text-sub">还没有已解析的资料，可先去「上传资料」页添加。</span>
            )}
          </div>
          {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
        </div>
      </div>

      <div className="card divide-y divide-line">
        {banks.length === 0 ? (
          <p className="px-5 py-8 text-center text-[12px] text-sub">还没有题库，先在上面创建一个。</p>
        ) : (
          banks.map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink">{b.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                  草稿 {b.draft} · 已审核 {b.published} · 停用 {b.retired} · {b.createdAtLabel}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link className="btn btn-primary" href={`/teacher/exam/banks/${b.id}`}>
                  查看题目
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => remove(b.id, b.title)}
                  disabled={deleting === b.id}
                >
                  {deleting === b.id ? "删除中…" : "删除"}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
