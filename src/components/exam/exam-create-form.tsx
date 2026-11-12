"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export interface ExamClassOption {
  id: string;
  name: string;
}

export interface ExamBankOption {
  id: string;
  title: string;
  published: number;
}

export function ExamCreateForm({
  classes,
  banks,
}: {
  classes: ExamClassOption[];
  banks: ExamBankOption[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [bankId, setBankId] = useState(banks[0]?.id ?? "");
  const [count, setCount] = useState(5);
  const [points, setPoints] = useState(2);
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  async function create() {
    if (!title.trim()) return setError("请填写考试名称");
    if (!classId) return setError("请先创建班级");
    if (!bankId) return setError("请先创建题库并审核题目");
    setBusy(true);
    setError("");
    setOk("");
    try {
      const res = await fetch("/api/exam/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          classId,
          bankId,
          count,
          points,
          ...(startAt ? { startAt: new Date(startAt).toISOString() } : {}),
          ...(endAt ? { endAt: new Date(endAt).toISOString() } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "组卷失败");
      setOk(`组卷成功，共 ${j.questionCount} 道题，状态为「未发布」。`);
      setTitle("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "组卷失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h2 className="display text-[14.5px] text-ink">新建考试（组卷）</h2>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-sub">
          只从已审核通过的题目中抽题，发布时冻结成快照。考试时间范围是开放窗口，进入后不限答题时长。
        </p>
      </div>
      <div className="space-y-4 px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="exam-title">考试名称</label>
            <input id="exam-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：第一单元随堂测验" disabled={busy} />
          </div>
          <div>
            <label className="label" htmlFor="exam-class">发布班级</label>
            <select id="exam-class" className="input" value={classId} onChange={(e) => setClassId(e.target.value)} disabled={busy}>
              {classes.length === 0 && <option value="">暂无班级</option>}
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="exam-bank">题库</label>
            <select id="exam-bank" className="input" value={bankId} onChange={(e) => setBankId(e.target.value)} disabled={busy}>
              {banks.length === 0 && <option value="">暂未创建题库</option>}
              {banks.map((b) => <option key={b.id} value={b.id}>{b.title}（已审核 {b.published} 题）</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="exam-count">题目数</label>
              <input id="exam-count" type="number" min={1} max={50} className="input" value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} disabled={busy} />
            </div>
            <div>
              <label className="label" htmlFor="exam-points">每题分值</label>
              <input id="exam-points" type="number" min={0.5} max={100} step={0.5} className="input" value={points} onChange={(e) => setPoints(Math.max(0.5, Number(e.target.value) || 2))} disabled={busy} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="exam-start">开始时间（可选）</label>
            <input id="exam-start" type="datetime-local" className="input" value={startAt} onChange={(e) => setStartAt(e.target.value)} disabled={busy} />
          </div>
          <div>
            <label className="label" htmlFor="exam-end">结束时间（可选）</label>
            <input id="exam-end" type="datetime-local" className="input" value={endAt} onChange={(e) => setEndAt(e.target.value)} disabled={busy} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={create} disabled={busy || classes.length === 0 || banks.length === 0}>
            {busy ? "组卷中…" : "创建考试"}
          </button>
          <span className="text-[11px] leading-relaxed text-sub">创建后需在列表里点「发布」，学生才能看到。</span>
        </div>
        {ok && <p className="text-[11.5px] text-grade-excellent">{ok}</p>}
        {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
      </div>
    </div>
  );
}
