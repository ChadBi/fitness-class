"use client";

/**
 * 题库详情（v2）：关联资料 → AI 出题（服务端任务，可断线续跑）→ 逐题审核。
 * 资料区不再提供出题入口，出题只在这里发起。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { QuestionList, type QuestionItem } from "@/components/exam/question-list";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  MAX_QUESTIONS_PER_GENERATION,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  type Difficulty,
  type QuestionType,
} from "@/lib/exam/types";

export interface BankMaterialOption {
  id: string;
  fileName: string;
  charCount: number;
  linked: boolean;
}

export interface BankQuestion extends QuestionItem {
  materialId: string | null;
}

export interface JobView {
  id: string;
  status: string;
  created: number;
  total: number;
  doneBatches: number;
  batches: number;
  round: number;
  error: string | null;
}

const DEFAULT_COUNTS: Record<QuestionType, number> = {
  SINGLE_CHOICE: 5,
  MULTI_CHOICE: 3,
  TRUE_FALSE: 2,
  FILL_BLANK: 0,
};

export function BankDetail({
  bankId,
  bankTitle,
  materials,
  questions,
  activeJob,
}: {
  bankId: string;
  bankTitle: string;
  materials: BankMaterialOption[];
  questions: BankQuestion[];
  activeJob: JobView | null;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(materials.filter((m) => m.linked).map((m) => m.id));
  const [showPicker, setShowPicker] = useState(false);
  const [savingLinks, setSavingLinks] = useState(false);
  const [counts, setCounts] = useState<Record<QuestionType, number>>(DEFAULT_COUNTS);
  const [difficulty, setDifficulty] = useState<Difficulty>("MEDIUM");
  const [topic, setTopic] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [job, setJob] = useState<JobView | null>(activeJob);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [bulkBusy, setBulkBusy] = useState(false);

  const total = QUESTION_TYPES.reduce((s, t) => s + (counts[t] || 0), 0);
  const parsed = materials;
  const linkedCount = selected.length;
  const nameById = new Map(parsed.map((m) => [m.id, m.fileName]));

  // 服务端任务推进：每次状态变化触发下一步，页面刷新后从 activeJob 续跑
  useEffect(() => {
    if (!job || job.status === "DONE" || job.status === "FAILED") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/exam/banks/${bankId}/jobs/${job.id}`, { method: "POST" });
        const j = await res.json();
        if (cancelled) return;
        if (!j.ok) throw new Error(j.error ?? "出题任务推进失败");
        setJob(j.job as JobView);
        if (j.job.status === "DONE" || j.job.status === "FAILED") router.refresh();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "出题任务中断");
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [job, bankId, router]);

  async function saveLinks(ids: string[]) {
    setSavingLinks(true);
    setError("");
    try {
      const res = await fetch(`/api/exam/banks/${bankId}/materials`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialIds: ids }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "保存失败");
      setNotice(`已关联 ${ids.length} 份资料，增删关联不影响已有题目。`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSavingLinks(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function startJob() {
    if (linkedCount === 0) return setError("请先关联至少一份已解析的资料");
    if (total < 1 || total > MAX_QUESTIONS_PER_GENERATION) {
      return setError(`题目总数需在 1–${MAX_QUESTIONS_PER_GENERATION} 之间`);
    }
    setStarting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/exam/banks/${bankId}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          typeCounts: counts,
          difficulty,
          ...(topic.trim() ? { topic: topic.trim() } : {}),
          ...(customPrompt.trim() ? { customPrompt: customPrompt.trim() } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "创建出题任务失败");
      setJob(j.job as JobView);
      setNotice("出题任务已创建，逐批生成并即时写入草稿；可关闭页面，回来会继续。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建出题任务失败");
    } finally {
      setStarting(false);
    }
  }

  async function bulkStatus(status: "PUBLISHED" | "RETIRED") {
    const targets = filtered.filter((q) => q.status === "DRAFT");
    if (targets.length === 0) return;
    if (!window.confirm(`确定把当前筛选下的 ${targets.length} 道草稿题${status === "PUBLISHED" ? "全部审核通过" : "全部停用"}？`)) return;
    setBulkBusy(true);
    setError("");
    try {
      const results = await Promise.allSettled(
        targets.map((q) =>
          fetch(`/api/exam/questions/${q.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status }),
          })
        )
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      setNotice(`已处理 ${targets.length - failed} 道题${failed ? `，失败 ${failed} 道` : ""}。`);
      router.refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  const filtered =
    filter === "ALL"
      ? questions
      : filter === "NONE"
        ? questions.filter((q) => !q.materialId)
        : questions.filter((q) => q.materialId === filter);
  const running = !!job && job.status !== "DONE" && job.status !== "FAILED";
  const allocation = linkedCount > 0
    ? `${Math.floor(total / linkedCount)}${total % linkedCount ? `～${Math.ceil(total / linkedCount)}` : ""} 道/份`
    : "—";

  return (
    <div className="w-full space-y-5">
      <Link href="/teacher/exam" className="text-[11.5px] font-semibold text-brand">
        ← 返回工作台
      </Link>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="display text-[17px] text-ink">{bankTitle}</h1>
        <p className="text-[11.5px] text-sub">草稿 {questions.filter((q) => q.status === "DRAFT").length} · 已审核 {questions.filter((q) => q.status === "PUBLISHED").length} · 停用 {questions.filter((q) => q.status === "RETIRED").length}</p>
      </div>

      {notice && <p className="text-[11.5px] leading-relaxed text-grade-excellent">{notice}</p>}
      {error && <p className="text-[11.5px] leading-relaxed text-grade-fail">{error}</p>}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="display text-[14.5px] text-ink">关联资料</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-sub">一个题库可关联多份资料；增删关联只影响之后出的题。</p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => setShowPicker((v) => !v)}>
            {showPicker ? "收起资料列表" : "＋ 添加 / 调整资料"}
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            {selected.length === 0 && <p className="text-[11.5px] text-sub">尚未关联资料，先添加后才能出题。</p>}
            {selected.map((id) => (
              <button
                key={id}
                type="button"
                className="tag"
                onClick={() => {
                  const next = selected.filter((x) => x !== id);
                  setSelected(next);
                  void saveLinks(next);
                }}
                title="点击移除"
              >
                {nameById.get(id) ?? "已删除的资料"} ×
              </button>
            ))}
          </div>

          {showPicker && (
            <div className="rounded-btn border border-line px-4 py-3">
              <p className="mb-2 text-[11px] text-sub">从我的资料中多选（仅显示已解析）</p>
              <div className="space-y-1">
                {parsed.length === 0 && <p className="text-[11.5px] text-sub">还没有已解析的资料，请回工作台上传。</p>}
                {parsed.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-[12px] text-ink">
                    <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
                    <span className="truncate">{m.fileName}</span>
                    <span className="text-[11px] text-sub">{m.charCount.toLocaleString()} 字</span>
                  </label>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-3">
                <button type="button" className="btn btn-primary" disabled={savingLinks} onClick={() => void saveLinks(selected)}>
                  {savingLinks ? "保存中…" : "保存关联"}
                </button>
                <span className="text-[11px] text-sub">已选 {selected.length} 份</span>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="display text-[14.5px] text-ink">AI 出题</h2>
          <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
            按份平均分配题数（当前 {allocation}），全文均匀取样、不留资料尾部；生成结果即时写入草稿。
          </p>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <span className="label">题型数量（合计 {total} 道，上限 {MAX_QUESTIONS_PER_GENERATION}）</span>
            <div className="mt-1.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {QUESTION_TYPES.map((t) => (
                <div key={t}>
                  <label className="text-[11px] text-sub" htmlFor={`count-${t}`}>{QUESTION_TYPE_LABEL[t]}</label>
                  <input
                    id={`count-${t}`}
                    type="number"
                    min={0}
                    max={MAX_QUESTIONS_PER_GENERATION}
                    className="input mt-1"
                    value={counts[t]}
                    onChange={(e) => setCounts({ ...counts, [t]: Math.max(0, Math.min(MAX_QUESTIONS_PER_GENERATION, Number(e.target.value) || 0)) })}
                    disabled={running || starting}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="bank-difficulty">难度</label>
              <select id="bank-difficulty" className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} disabled={running || starting}>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="bank-topic">主题 / 章节范围（可选）</label>
              <input id="bank-topic" className="input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="如：第一章 心肺耐力" disabled={running || starting} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="bank-custom">附加要求（可选）</label>
            <textarea id="bank-custom" className="input min-h-[64px]" value={customPrompt} onChange={(e) => setCustomPrompt(e.target.value)} placeholder="如：不要考年份数字，重点考概念辨析" disabled={running || starting} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={() => void startJob()} disabled={running || starting || linkedCount === 0}>
              {starting ? "创建任务中…" : running ? "生成中…" : "生成题目"}
            </button>
            {job && (
              <span className="text-[11.5px] text-sub">
                {running
                  ? `服务端任务：第 ${job.doneBatches}/${job.batches} 批 · 已写入 ${job.created}/${job.total} 道${job.round > 0 ? ` · 补题第 ${job.round} 轮` : ""}`
                  : `任务结束：已写入 ${job.created}/${job.total} 道`}
              </span>
            )}
          </div>
          {job?.error && <p className="text-[11.5px] leading-relaxed text-grade-fail">{job.error}</p>}
          {running && (
            <div className="h-1.5 w-full rounded bg-well">
              <div className="h-1.5 rounded bg-brand transition-all" style={{ width: `${job.batches ? Math.round((job.doneBatches / job.batches) * 100) : 0}%` }} />
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="display text-[14.5px] text-ink">题目</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input max-w-[220px]" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="按来源资料筛选">
              <option value="ALL">全部来源</option>
              {parsed.filter((m) => selected.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.fileName}</option>)}
              <option value="NONE">未标来源</option>
            </select>
            <button type="button" className="btn btn-ghost" disabled={bulkBusy} onClick={() => void bulkStatus("PUBLISHED")}>批量通过</button>
            <button type="button" className="btn btn-ghost" disabled={bulkBusy} onClick={() => void bulkStatus("RETIRED")}>批量停用</button>
          </div>
        </div>
        <QuestionList questions={filtered} />
      </section>
    </div>
  );
}
