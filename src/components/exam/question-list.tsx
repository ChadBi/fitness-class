"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  QUESTION_TYPE_LABEL,
  type Difficulty,
  type QuestionType,
} from "@/lib/exam/types";

export interface QuestionItem {
  id: string;
  type: QuestionType;
  stem: string;
  options: string[];
  answer: string;
  analysis: string | null;
  difficulty: Difficulty;
  chapter: string | null;
  points: number;
  status: string;
}

interface FormState {
  stem: string;
  optionsText: string;
  answer: string;
  analysis: string;
  difficulty: Difficulty;
  chapter: string;
  points: number;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "草稿", cls: "text-grade-pass" },
  PUBLISHED: { label: "已审核", cls: "text-grade-excellent" },
  RETIRED: { label: "已停用", cls: "text-sub" },
};

function toForm(q: QuestionItem): FormState {
  return {
    stem: q.stem,
    optionsText: q.options.join("\n"),
    answer: q.answer,
    analysis: q.analysis ?? "",
    difficulty: q.difficulty,
    chapter: q.chapter ?? "",
    points: q.points,
  };
}

export function QuestionList({ questions }: { questions: QuestionItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState("");

  async function patch(id: string, data: Record<string, unknown>, closeEditor = false) {
    setBusy(id);
    setError("");
    try {
      const res = await fetch(`/api/exam/questions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "操作失败");
      if (closeEditor) {
        setEditing(null);
        setForm(null);
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("确定删除这道题？")) return;
    setBusy(id);
    setError("");
    try {
      const res = await fetch(`/api/exam/questions/${id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setBusy(null);
    }
  }

  if (questions.length === 0) {
    return (
      <div className="card px-5 py-10 text-center text-[12px] text-sub">
        题库还是空的，用上面的「AI 出题」生成第一批草稿题。
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
      {questions.map((q, idx) => {
        const s = STATUS[q.status] ?? { label: q.status, cls: "text-sub" };
        const isEditing = editing === q.id && form !== null;
        return (
          <div key={q.id} className="card px-5 py-4">
            <div className="mb-2 flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] text-sub">#{idx + 1}</span>
              <span className="tag">{QUESTION_TYPE_LABEL[q.type]}</span>
              <span className={`text-[11px] font-semibold ${s.cls}`}>{s.label}</span>
              <span className="text-[11px] text-sub">{DIFFICULTY_LABEL[q.difficulty]}</span>
              {q.chapter && <span className="text-[11px] text-sub">· {q.chapter}</span>}
              <span className="text-[11px] text-sub">· {q.points} 分</span>
            </div>

            {isEditing && form ? (
              <div className="space-y-3">
                <div>
                  <label className="label">题干</label>
                  <textarea
                    className="input min-h-[70px]"
                    value={form.stem}
                    onChange={(e) => setForm({ ...form, stem: e.target.value })}
                  />
                </div>
                {q.type !== "FILL_BLANK" && (
                  <div>
                    <label className="label">选项（每行一个，判断题请保持「正确 / 错误」两行）</label>
                    <textarea
                      className="input min-h-[90px]"
                      value={form.optionsText}
                      onChange={(e) => setForm({ ...form, optionsText: e.target.value })}
                    />
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">正确答案{q.type === "FILL_BLANK" ? "（多个等价答案用 | 分隔）" : ""}</label>
                    <input
                      className="input"
                      value={form.answer}
                      onChange={(e) => setForm({ ...form, answer: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">难度</label>
                    <select
                      className="input"
                      value={form.difficulty}
                      onChange={(e) => setForm({ ...form, difficulty: e.target.value as Difficulty })}
                    >
                      {DIFFICULTIES.map((d) => (
                        <option key={d} value={d}>
                          {DIFFICULTY_LABEL[d]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">章节 / 知识点</label>
                    <input
                      className="input"
                      value={form.chapter}
                      onChange={(e) => setForm({ ...form, chapter: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">分值</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className="input"
                      value={form.points}
                      onChange={(e) => setForm({ ...form, points: Number(e.target.value) || 0 })}
                    />
                  </div>
                </div>
                <div>
                  <label className="label">答案解析</label>
                  <textarea
                    className="input min-h-[60px]"
                    value={form.analysis}
                    onChange={(e) => setForm({ ...form, analysis: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy === q.id}
                    onClick={() =>
                      void patch(
                        q.id,
                        {
                          stem: form.stem,
                          options: form.optionsText.split("\n").map((x) => x.trim()).filter(Boolean),
                          answer: form.answer,
                          analysis: form.analysis,
                          difficulty: form.difficulty,
                          chapter: form.chapter,
                          points: form.points,
                        },
                        true
                      )
                    }
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setEditing(null);
                      setForm(null);
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-[13px] leading-relaxed text-ink">{q.stem}</p>
                {q.options.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {q.options.map((o, i) => (
                      <p key={i} className="text-[11.5px] text-body">
                        {String.fromCharCode(65 + i)}. {o}
                      </p>
                    ))}
                  </div>
                )}
                <div className="mt-2.5 rounded-btn border border-line bg-well px-3 py-2 text-[11.5px] leading-relaxed">
                  <span className="font-semibold text-ink">答案：{q.answer}</span>
                  {q.analysis && <span className="ml-2 text-sub">解析：{q.analysis}</span>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {q.status === "DRAFT" && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy === q.id}
                      onClick={() => void patch(q.id, { status: "PUBLISHED" })}
                    >
                      审核通过
                    </button>
                  )}
                  {q.status === "PUBLISHED" && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busy === q.id}
                      onClick={() => void patch(q.id, { status: "DRAFT" })}
                    >
                      撤回审核
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === q.id}
                    onClick={() => {
                      setEditing(q.id);
                      setForm(toForm(q));
                    }}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === q.id}
                    onClick={() => void patch(q.id, { status: q.status === "RETIRED" ? "DRAFT" : "RETIRED" })}
                  >
                    {q.status === "RETIRED" ? "恢复" : "停用"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === q.id}
                    onClick={() => void remove(q.id)}
                  >
                    删除
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
