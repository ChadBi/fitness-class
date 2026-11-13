"use client";

/**
 * 教师考试工作台首页（v2）：顶部统计条 → 最近考试 → 左资料 / 右题库。
 * 右上「发布考试」打开抽屉创建草稿（两步发布），「新建题库」是只填名称的弹窗。
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatStrip } from "@/components/ui";
import { ExamActions } from "@/components/exam/exam-actions";
import { MaterialList, type MaterialItem } from "@/components/exam/material-list";
import { MaterialUploader } from "@/components/exam/material-uploader";

export interface WorkbenchBank {
  id: string;
  title: string;
  materialCount: number;
  draft: number;
  published: number;
  retired: number;
  createdAtLabel: string;
}

export interface WorkbenchExam {
  id: string;
  title: string;
  className: string;
  status: string;
  windowLabel: string;
  questionCount: number;
  totalPoints: number;
  attemptCount: number;
  createdAtLabel: string;
}

export interface WorkbenchClass {
  id: string;
  name: string;
}

export interface WorkbenchBankOption {
  id: string;
  title: string;
  published: number;
}

const WINDOW_CLS: Record<string, string> = {
  DRAFT: "text-sub",
  UPCOMING: "text-grade-pass",
  OPEN: "text-grade-excellent",
  ENDED: "text-sub",
  CLOSED: "text-sub",
};

export function ExamWorkbench(props: {
  materialItems: MaterialItem[];
  banks: WorkbenchBank[];
  exams: WorkbenchExam[];
  classes: WorkbenchClass[];
  bankOptions: WorkbenchBankOption[];
  stats: { materials: number; parsed: number; chars: number; banks: number; published: number };
}) {
  const router = useRouter();
  const [showExamDrawer, setShowExamDrawer] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [bankTitle, setBankTitle] = useState("");
  const [creatingBank, setCreatingBank] = useState(false);
  const [deletingBank, setDeletingBank] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [title, setTitle] = useState("");
  const [classId, setClassId] = useState(props.classes[0]?.id ?? "");
  const [bankId, setBankId] = useState(props.bankOptions[0]?.id ?? "");
  const [count, setCount] = useState(5);
  const [points, setPoints] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [savingExam, setSavingExam] = useState(false);

  async function createBank() {
    if (!bankTitle.trim()) return setError("请填写题库名称");
    setCreatingBank(true);
    setError("");
    try {
      const res = await fetch("/api/exam/banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: bankTitle.trim() }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "创建失败");
      setShowBankModal(false);
      setBankTitle("");
      setNotice("空题库已创建，点进题库就能关联资料并出题。");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败");
    } finally {
      setCreatingBank(false);
    }
  }

  async function removeBank(b: WorkbenchBank) {
    if (!window.confirm(`确定删除题库「${b.title}」？其中 ${b.draft + b.published + b.retired} 道题会一并删除，已发布考试的快照不受影响。`)) return;
    setDeletingBank(b.id);
    setError("");
    try {
      const res = await fetch(`/api/exam/banks/${b.id}`, { method: "DELETE" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      setDeletingBank(null);
    }
  }

  async function createExam() {
    if (!title.trim()) return setError("请填写考试名称");
    if (!classId) return setError("请先创建班级");
    if (!bankId) return setError("请先创建题库并审核题目");
    setSavingExam(true);
    setError("");
    try {
      const res = await fetch("/api/exam/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          classId,
          bankId,
          count,
          ...(points.trim() ? { points: Number(points) } : {}),
          ...(startAt ? { startAt: new Date(startAt).toISOString() } : {}),
          ...(endAt ? { endAt: new Date(endAt).toISOString() } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "组卷失败");
      setShowExamDrawer(false);
      setTitle("");
      setNotice(`草稿已创建（${j.questionCount} 道题），请在「最近考试」里点「发布」，学生才能看到。`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "组卷失败");
    } finally {
      setSavingExam(false);
    }
  }

  const visibleExams = expanded ? props.exams : props.exams.slice(0, 5);

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12px] leading-relaxed text-sub">
          资料与题库归你所有，班级只在发布考试时选择；题目审核通过后才能组卷。
        </p>
        <button type="button" className="btn btn-primary" onClick={() => { setError(""); setShowExamDrawer(true); }}>
          ＋ 发布考试
        </button>
      </div>

      <StatStrip
        items={[
          { label: "资料", value: props.stats.materials, unit: "份" },
          { label: "已解析", value: props.stats.parsed, unit: "份" },
          { label: "可用文字", value: props.stats.chars.toLocaleString(), unit: "字" },
          { label: "题库 / 已审核题", value: `${props.stats.banks} / ${props.stats.published}`, unit: "个" },
        ]}
      />

      {notice && <p className="text-[11.5px] leading-relaxed text-grade-excellent">{notice}</p>}
      {error && !showExamDrawer && !showBankModal && (
        <p className="text-[11.5px] leading-relaxed text-grade-fail">{error}</p>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="display text-[14.5px] text-ink">最近考试</h2>
            <p className="mt-0.5 text-[11px] text-sub">创建后是未发布草稿，点「发布」学生才可见；到期会自动收卷。</p>
          </div>
          {props.exams.length > 5 && (
            <button type="button" className="btn btn-ghost" onClick={() => setExpanded(!expanded)}>
              {expanded ? "收起" : `查看全部 ${props.exams.length} 场`}
            </button>
          )}
        </div>
        <div className="divide-y divide-line">
          {visibleExams.length === 0 ? (
            <p className="px-5 py-7 text-center text-[12px] text-sub">还没有考试，点右上角「发布考试」组一份卷。</p>
          ) : (
            visibleExams.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{e.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    {e.className} · <span className={WINDOW_CLS[e.windowLabel] ?? "text-sub"}>{e.windowLabel}</span> ·{" "}
                    {e.questionCount} 题 / {e.totalPoints} 分 · {e.attemptCount} 人已考 · {e.createdAtLabel}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link href={`/teacher/exam/exams/${e.id}`} className="btn btn-ghost">
                    查看结果
                  </Link>
                  <ExamActions id={e.id} status={e.status} title={e.title} />
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="display text-[14.5px] text-ink">资料管理与上传</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
              一次可上传多份；解析后只保留全文文本，原始文件自动清理。
            </p>
          </div>
          <div className="space-y-3 px-5 py-4">
            <MaterialUploader />
            <MaterialList items={props.materialItems} />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <div>
              <h2 className="display text-[14.5px] text-ink">题库创建与管理</h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-sub">先建空题库，进去后勾选要关联的资料。</p>
            </div>
            <button type="button" className="btn btn-primary shrink-0" onClick={() => { setError(""); setShowBankModal(true); }}>
              ＋ 新建题库
            </button>
          </div>
          <div className="divide-y divide-line">
            {props.banks.length === 0 ? (
              <p className="px-5 py-7 text-center text-[12px] text-sub">还没有题库，点右上角「新建题库」。</p>
            ) : (
              props.banks.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink">{b.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                      关联 {b.materialCount} 份资料 · 草稿 {b.draft} / 已审核 {b.published} / 停用 {b.retired} · {b.createdAtLabel}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Link href={`/teacher/exam/banks/${b.id}`} className="btn btn-primary">
                      进入题库
                    </Link>
                    <button type="button" className="btn btn-ghost" onClick={() => void removeBank(b)} disabled={deletingBank === b.id}>
                      删除
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {showBankModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" onClick={() => setShowBankModal(false)}>
          <div className="card w-full max-w-sm space-y-4 p-5" onClick={(e) => e.stopPropagation()}>
            <div>
              <h2 className="display text-[15px] text-ink">新建题库</h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-sub">只填名称，创建后进题库选择关联资料。</p>
            </div>
            <div>
              <label className="label" htmlFor="wb-bank-title">题库名称</label>
              <input
                id="wb-bank-title"
                className="input"
                value={bankTitle}
                onChange={(e) => setBankTitle(e.target.value)}
                placeholder="如：第一单元测验"
                disabled={creatingBank}
                autoFocus
              />
            </div>
            {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setShowBankModal(false)}>取消</button>
              <button type="button" className="btn btn-primary" onClick={() => void createBank()} disabled={creatingBank}>
                {creatingBank ? "创建中…" : "创建空题库"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showExamDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setShowExamDrawer(false)}>
          <div className="h-full w-full max-w-md overflow-y-auto bg-canvas px-5 py-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="display text-[15px] text-ink">发布考试 · 第一步组卷</h2>
                <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
                  从已审核题目抽题，创建后是未发布草稿；回到最近考试点「发布」学生才能看到。
                </p>
              </div>
              <button type="button" className="btn btn-ghost shrink-0" onClick={() => setShowExamDrawer(false)}>关闭</button>
            </div>

            <div className="card space-y-4 p-5">
              <div>
                <label className="label" htmlFor="wb-exam-title">考试名称</label>
                <input id="wb-exam-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：第一单元随堂测验" disabled={savingExam} />
              </div>
              <div>
                <label className="label" htmlFor="wb-exam-class">发布班级</label>
                <select id="wb-exam-class" className="input" value={classId} onChange={(e) => setClassId(e.target.value)} disabled={savingExam}>
                  {props.classes.length === 0 && <option value="">暂无班级</option>}
                  {props.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="wb-exam-bank">题库</label>
                <select id="wb-exam-bank" className="input" value={bankId} onChange={(e) => setBankId(e.target.value)} disabled={savingExam}>
                  {props.bankOptions.length === 0 && <option value="">暂未创建题库</option>}
                  {props.bankOptions.map((b) => <option key={b.id} value={b.id}>{b.title}（已审核 {b.published} 题）</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="wb-exam-count">题目数</label>
                  <input id="wb-exam-count" type="number" min={1} max={50} className="input" value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} disabled={savingExam} />
                </div>
                <div>
                  <label className="label" htmlFor="wb-exam-points">每题分值（可选）</label>
                  <input id="wb-exam-points" type="number" min={0.5} max={100} step={0.5} className="input" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="留空用题库分值" disabled={savingExam} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="wb-exam-start">开始时间（可选）</label>
                  <input id="wb-exam-start" type="datetime-local" className="input" value={startAt} onChange={(e) => setStartAt(e.target.value)} disabled={savingExam} />
                </div>
                <div>
                  <label className="label" htmlFor="wb-exam-end">结束时间（可选）</label>
                  <input id="wb-exam-end" type="datetime-local" className="input" value={endAt} onChange={(e) => setEndAt(e.target.value)} disabled={savingExam} />
                </div>
              </div>
              {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
              <button type="button" className="btn btn-primary w-full" onClick={() => void createExam()} disabled={savingExam || props.classes.length === 0 || props.bankOptions.length === 0}>
                {savingExam ? "组卷中…" : "创建考试草稿"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
