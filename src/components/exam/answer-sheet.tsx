"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { QUESTION_TYPE_LABEL, type StudentQuestion } from "@/lib/exam/types";

interface AttemptResponse {
  ok: boolean;
  status?: string;
  attemptId?: string;
  error?: string;
  finished?: boolean;
  exam?: { title: string; totalPoints: number; startAt: string | null; endAt: string | null };
  questions?: StudentQuestion[];
  answers?: Record<string, string>;
}

type SaveState = "idle" | "saving" | "saved" | "error";

export function AnswerSheet({ examId }: { examId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AttemptResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [submitting, setSubmitting] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const dirtyRef = useRef<Set<string>>(new Set());
  const answersRef = useRef<Record<string, string>>({});

  useEffect(() => {
    return () => {
      Object.values(timers.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/exam/exams/${examId}/attempt`, { method: "POST" });
        const j = (await res.json()) as AttemptResponse;
        if (cancelled) return;
        if (j.finished || j.status === "SUBMITTED") {
          if (j.attemptId) router.replace(`/me/exam/attempts/${j.attemptId}`);
          else setError(j.error ?? "考试已结束");
          return;
        }
        if (!j.ok) {
          setError(j.error ?? "无法进入考试");
          return;
        }
        setData(j);
        const init = j.answers ?? {};
        answersRef.current = init;
        dirtyRef.current.clear();
        setAnswers(init);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "加载失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [examId, router]);

  async function saveOne(questionId: string, value: string) {
    if (!data?.attemptId) return;
    const res = await fetch(`/api/exam/attempts/${data.attemptId}/answers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, answer: value }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      throw new Error(j?.error ?? "答案保存失败");
    }
    if (answersRef.current[questionId] === value) {
      dirtyRef.current.delete(questionId);
    }
  }

  function change(questionId: string, value: string) {
    answersRef.current = { ...answersRef.current, [questionId]: value };
    dirtyRef.current.add(questionId);
    setAnswers(answersRef.current);
    setSaveState("saving");
    clearTimeout(timers.current[questionId]);
    timers.current[questionId] = setTimeout(() => {
      saveOne(questionId, value)
        .then(() => setSaveState("saved"))
        .catch((e: unknown) => {
          setSaveState("error");
          setError(e instanceof Error ? e.message : "答案保存失败");
        });
    }, 450);
  }

  function toggleMulti(questionId: string, letter: string) {
    const current = (answers[questionId] ?? "").split(",").filter(Boolean);
    const next = current.includes(letter)
      ? current.filter((l) => l !== letter)
      : [...current, letter];
    change(questionId, next.sort().join(","));
  }

  async function submit() {
    if (!data?.attemptId) return;
    if (!window.confirm("确认交卷？交卷后不能再修改答案。")) return;
    setSubmitting(true);
    setError("");
    try {
      Object.values(timers.current).forEach((t) => clearTimeout(t));
      // 仅 flush 尚未确认落库的脏答案，一次批量请求避免并发风暴
      const pending = [...dirtyRef.current];
      if (pending.length > 0) {
        const items = pending.map((qid) => ({
          questionId: qid,
          answer: answersRef.current[qid] ?? "",
        }));
        const flushRes = await fetch(`/api/exam/attempts/${data.attemptId}/answers`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
        });
        if (!flushRes.ok) {
          const j = await flushRes.json().catch(() => null);
          throw new Error(j?.error ?? "答案保存失败");
        }
        for (const item of items) {
          if (answersRef.current[item.questionId] === item.answer) {
            dirtyRef.current.delete(item.questionId);
          }
        }
      }
      const res = await fetch(`/api/exam/attempts/${data.attemptId}/submit`, { method: "POST" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "交卷失败");
      router.replace(`/me/exam/attempts/${j.attemptId as string}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "交卷失败");
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="card px-5 py-12 text-center text-[12px] text-sub">正在载入试卷…</div>;
  }
  if (!data) {
    return (
      <div className="card px-5 py-10 text-center">
        <p className="text-[13px] text-ink">无法进入考试</p>
        <p className="mt-1.5 text-[11.5px] text-grade-fail">{error}</p>
      </div>
    );
  }

  const questions = data.questions ?? [];
  const answered = questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length;

  return (
    <div className="space-y-4">
      <div className="card px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="display text-[15px] text-ink">{data.exam?.title ?? "考试"}</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
              共 {questions.length} 题 / {data.exam?.totalPoints ?? 0} 分 · 已作答 {answered} 题 ·{" "}
              <span className="font-semibold text-ink">不计时，进入后不限答题时长</span>
            </p>
            {data.exam?.endAt && (
              <p className="mt-1 text-[11px] text-sub">
                开放截止：{new Date(data.exam.endAt).toLocaleString("zh-CN")}
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className="text-[11px] text-sub">
              {saveState === "saving" ? "保存中…" : saveState === "saved" ? "答案已保存" : saveState === "error" ? "保存失败" : "答案自动保存"}
            </span>
            <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={submitting}>
              {submitting ? "交卷中…" : "交卷"}
            </button>
          </div>
        </div>
        {error && <p className="mt-2 text-[11.5px] text-grade-fail">{error}</p>}
      </div>

      {questions.length === 0 && (
        <div className="card px-5 py-10 text-center text-[12px] text-sub">这份试卷还没有题目。</div>
      )}

      {questions.map((q, idx) => {
        const value = answers[q.id] ?? "";
        return (
          <div key={q.id} className="card px-5 py-4">
            <div className="mb-2 flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] text-sub">#{idx + 1}</span>
              <span className="tag">{QUESTION_TYPE_LABEL[q.type]}</span>
              <span className="text-[11px] text-sub">{q.points} 分</span>
              {q.chapter && <span className="text-[11px] text-sub">· {q.chapter}</span>}
            </div>
            <p className="text-[13px] leading-relaxed text-ink">{q.stem}</p>

            <div className="mt-3 space-y-2">
              {(q.type === "SINGLE_CHOICE" || q.type === "TRUE_FALSE" || q.type === "MULTI_CHOICE") &&
                q.options.map((opt, i) => {
                  const letter = String.fromCharCode(65 + i);
                  const isMulti = q.type === "MULTI_CHOICE";
                  const checked = isMulti ? value.split(",").includes(letter) : value === (q.type === "TRUE_FALSE" ? opt : letter);
                  return (
                    <label key={i} className="flex cursor-pointer items-start gap-2.5 rounded-btn border border-line px-3 py-2 text-[12px] leading-relaxed text-body hover:border-brand-line">
                      <input
                        type={isMulti ? "checkbox" : "radio"}
                        name={q.id}
                        className="mt-0.5"
                        checked={checked}
                        onChange={() =>
                          isMulti
                            ? toggleMulti(q.id, letter)
                            : change(q.id, q.type === "TRUE_FALSE" ? opt : letter)
                        }
                      />
                      <span>
                        {q.type !== "TRUE_FALSE" && <b className="mr-1.5 text-ink">{letter}.</b>}
                        {opt}
                      </span>
                    </label>
                  );
                })}

              {q.type === "FILL_BLANK" && (
                <input
                  className="input"
                  value={value}
                  onChange={(e) => change(q.id, e.target.value)}
                  placeholder="填写答案"
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
