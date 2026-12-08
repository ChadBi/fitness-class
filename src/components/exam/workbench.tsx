"use client";

/**
 * 教师考试工作台首页：
 *  - 顶部统计条与快捷操作（前往共享知识库 / 新建题库 / 发布考试）
 *  - 题库管理与出题（支持直接从已有审核题目的题库组卷）
 *  - 最近考试（支持状态筛选，支持创建草稿后一步发布或两步发布）
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatStrip } from "@/components/ui";
import { ExamActions } from "@/components/exam/exam-actions";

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
  windowKey: string;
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

type ExamFilter = "ALL" | "DRAFT" | "ACTIVE" | "ENDED";

const WINDOW_CLS: Record<string, string> = {
  DRAFT: "text-sub",
  UPCOMING: "text-grade-pass",
  OPEN: "text-grade-excellent",
  ENDED: "text-sub",
  CLOSED: "text-sub",
};

export function ExamWorkbench(props: {
  banks: WorkbenchBank[];
  exams: WorkbenchExam[];
  classes: WorkbenchClass[];
  bankOptions: WorkbenchBankOption[];
  initialExamBankId?: string;
  stats: {
    kbDocs: number;
    banks: number;
    published: number;
    draft: number;
    exams: number;
    openExams: number;
  };
}) {
  const router = useRouter();
  const initialValid =
    props.initialExamBankId && props.bankOptions.some((b) => b.id === props.initialExamBankId)
      ? props.initialExamBankId
      : undefined;
  const defaultBank =
    initialValid ??
    props.bankOptions.find((b) => b.published > 0)?.id ??
    props.bankOptions[0]?.id ??
    "";
  const defaultBankObj = props.bankOptions.find((b) => b.id === defaultBank);

  const [showExamDrawer, setShowExamDrawer] = useState(Boolean(initialValid));
  const [showBankModal, setShowBankModal] = useState(false);
  const [examFilter, setExamFilter] = useState<ExamFilter>("ALL");
  const [expanded, setExpanded] = useState(false);
  const [bankTitle, setBankTitle] = useState("");
  const [creatingBank, setCreatingBank] = useState(false);
  const [deletingBank, setDeletingBank] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [title, setTitle] = useState("");
  const [classId, setClassId] = useState(props.classes[0]?.id ?? "");
  const [bankId, setBankId] = useState(defaultBank);
  const [count, setCount] = useState(() =>
    defaultBankObj && defaultBankObj.published > 0 ? Math.min(5, defaultBankObj.published) : 5
  );
  const [points, setPoints] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [publishNow, setPublishNow] = useState(false);
  const [savingExam, setSavingExam] = useState(false);

  const selectedBank = props.bankOptions.find((b) => b.id === bankId);
  const maxAvailable = selectedBank?.published ?? 0;

  function openExamForBank(preferredId?: string) {
    setError("");
    const targetId =
      preferredId && props.bankOptions.some((b) => b.id === preferredId)
        ? preferredId
        : props.bankOptions.find((b) => b.published > 0)?.id ?? props.bankOptions[0]?.id ?? "";
    const target = props.bankOptions.find((b) => b.id === targetId);
    setBankId(targetId);
    if (target && target.published > 0) {
      setCount((prev) => Math.max(1, Math.min(prev || 5, target.published)));
    }
    setShowExamDrawer(true);
  }

  function handleBankSelect(nextId: string) {
    setBankId(nextId);
    const next = props.bankOptions.find((b) => b.id === nextId);
    if (next && next.published > 0) {
      setCount((prev) => Math.max(1, Math.min(prev || 5, next.published)));
    }
  }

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
      setNotice("题库已创建，进入题库即可从共享知识库关联资料并 AI 出题。");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败");
    } finally {
      setCreatingBank(false);
    }
  }

  async function removeBank(b: WorkbenchBank) {
    if (
      !window.confirm(
        `确定删除题库「${b.title}」？其中 ${b.draft + b.published + b.retired} 道题会一并删除，已发布考试的快照不受影响。`
      )
    ) {
      return;
    }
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
    if (maxAvailable === 0) return setError("所选题库暂无已审核题目，请先进入题库审核通过");
    if (count > maxAvailable) return setError(`已审核题目仅 ${maxAvailable} 道，请调小抽题数`);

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

      let publishedImmediate = false;
      if (publishNow && j.examId) {
        const pubRes = await fetch(`/api/exam/exams/${j.examId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "publish" }),
        });
        const pubJson = await pubRes.json();
        if (!pubRes.ok || !pubJson.ok) {
          setShowExamDrawer(false);
          setTitle("");
          router.refresh();
          setError(`草稿已创建（${j.questionCount} 道题），但立即发布失败：${pubJson.error ?? "未知错误"}`);
          return;
        }
        publishedImmediate = true;
      }

      setShowExamDrawer(false);
      setTitle("");
      setPublishNow(false);
      setNotice(
        publishedImmediate
          ? `考试已创建并立即发布（${j.questionCount} 道题），学生现可作答。`
          : `草稿已创建（${j.questionCount} 道题），可在「最近考试」里点击「发布」对学生开放。`
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "组卷失败");
    } finally {
      setSavingExam(false);
    }
  }

  const filteredExams = props.exams.filter((e) => {
    if (examFilter === "DRAFT") return e.windowKey === "DRAFT";
    if (examFilter === "ACTIVE") return e.windowKey === "OPEN" || e.windowKey === "UPCOMING";
    if (examFilter === "ENDED") return e.windowKey === "ENDED" || e.windowKey === "CLOSED";
    return true;
  });
  const visibleExams = expanded ? filteredExams : filteredExams.slice(0, 6);

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12px] leading-relaxed text-sub">
          资料统一在「知识库」维护；题库支持从私有资料或学校公共库选题出题，题目审核后即可组卷发布。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/teacher/kb" className="btn btn-ghost">
            前往知识库管理资料
          </Link>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setError("");
              setShowBankModal(true);
            }}
          >
            ＋ 新建题库
          </button>
          <button type="button" className="btn btn-primary" onClick={() => openExamForBank()}>
            ＋ 发布考试
          </button>
        </div>
      </div>

      <StatStrip
        items={[
          { label: "可用知识库文档", value: props.stats.kbDocs, unit: "份" },
          { label: "题库", value: props.stats.banks, unit: "个" },
          { label: "已审核 / 草稿题", value: `${props.stats.published} / ${props.stats.draft}`, unit: "道" },
          { label: "考试（进行中 / 总计）", value: `${props.stats.openExams} / ${props.stats.exams}`, unit: "场" },
        ]}
      />

      {notice && <p className="text-[11.5px] leading-relaxed text-grade-excellent">{notice}</p>}
      {error && !showExamDrawer && !showBankModal && (
        <p className="text-[11.5px] leading-relaxed text-grade-fail">{error}</p>
      )}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="display text-[14.5px] text-ink">题库管理与 AI 出题</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
              先建题库并关联知识库文档（支持公共库与私有库），AI 分批生成后逐题审核；已有审核题可直接点击「直接组卷」。
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary shrink-0"
            onClick={() => {
              setError("");
              setShowBankModal(true);
            }}
          >
            ＋ 新建题库
          </button>
        </div>
        <div className="divide-y divide-line">
          {props.banks.length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-sub">
              还没有题库，点击右上角「新建题库」开始出题。
            </p>
          ) : (
            props.banks.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-ink">{b.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    关联 {b.materialCount} 份知识库文档 · 草稿 {b.draft} / 已审核 {b.published} / 停用 {b.retired} ·{" "}
                    {b.createdAtLabel}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link href={`/teacher/exam/banks/${b.id}`} className="btn btn-primary">
                    进入出题/审核
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={b.published === 0}
                    title={b.published === 0 ? "暂无已审核题目" : "使用该题库直接组卷"}
                    onClick={() => openExamForBank(b.id)}
                  >
                    直接组卷
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => void removeBank(b)}
                    disabled={deletingBank === b.id}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="display text-[14.5px] text-ink">最近考试</h2>
            <p className="mt-0.5 text-[11px] text-sub">
              创建后可存为草稿或立即发布；到截止时间会自动收卷并按已保存答案判分。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: "全部" },
                { id: "DRAFT", label: "草稿" },
                { id: "ACTIVE", label: "进行中/待开考" },
                { id: "ENDED", label: "已结束" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setExamFilter(f.id);
                  setExpanded(false);
                }}
                className={`rounded-btn px-2.5 py-1 text-[11px] transition-colors ${
                  examFilter === f.id
                    ? "bg-brand text-white"
                    : "bg-well/60 text-body hover:bg-well hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
            {filteredExams.length > 6 && (
              <button type="button" className="btn btn-ghost ml-1" onClick={() => setExpanded(!expanded)}>
                {expanded ? "收起" : `展开全部 ${filteredExams.length} 场`}
              </button>
            )}
          </div>
        </div>
        <div className="divide-y divide-line">
          {visibleExams.length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-sub">
              {props.exams.length === 0
                ? "还没有考试，点击上方「发布考试」或题库旁的「直接组卷」组一份卷。"
                : "当前筛选条件下没有考试。"}
            </p>
          ) : (
            visibleExams.map((e) => (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{e.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    {e.className} ·{" "}
                    <span className={WINDOW_CLS[e.windowKey] ?? "text-sub"}>{e.windowLabel}</span> ·{" "}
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

      {showBankModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
          onClick={() => setShowBankModal(false)}
        >
          <div className="card w-full max-w-sm space-y-4 p-5" onClick={(e) => e.stopPropagation()}>
            <div>
              <h2 className="display text-[15px] text-ink">新建题库</h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
                填写题库名称，创建后进入题库关联知识库文档并 AI 出题。
              </p>
            </div>
            <div>
              <label className="label" htmlFor="wb-bank-title">
                题库名称
              </label>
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
              <button type="button" className="btn btn-ghost" onClick={() => setShowBankModal(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void createBank()}
                disabled={creatingBank}
              >
                {creatingBank ? "创建中…" : "创建题库"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showExamDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30"
          onClick={() => setShowExamDrawer(false)}
        >
          <div
            className="h-full w-full max-w-md overflow-y-auto bg-canvas px-5 py-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="display text-[15px] text-ink">组卷并发布考试</h2>
                <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
                  按章节轮询从已审核题目中抽题，发布时冻结快照，后续修改题库不会污染已开考成绩。
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                onClick={() => setShowExamDrawer(false)}
              >
                关闭
              </button>
            </div>

            <div className="card space-y-4 p-5">
              <div>
                <label className="label" htmlFor="wb-exam-title">
                  考试名称
                </label>
                <input
                  id="wb-exam-title"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="如：第一单元随堂测验"
                  disabled={savingExam}
                />
              </div>
              <div>
                <label className="label" htmlFor="wb-exam-class">
                  发布班级
                </label>
                <select
                  id="wb-exam-class"
                  className="input"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  disabled={savingExam}
                >
                  {props.classes.length === 0 && <option value="">暂无班级</option>}
                  {props.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="wb-exam-bank">
                  题库
                </label>
                <select
                  id="wb-exam-bank"
                  className="input"
                  value={bankId}
                  onChange={(e) => handleBankSelect(e.target.value)}
                  disabled={savingExam}
                >
                  {props.bankOptions.length === 0 && <option value="">暂未创建题库</option>}
                  {props.bankOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}（已审核 {b.published} 题）
                    </option>
                  ))}
                </select>
                {selectedBank && (
                  <p
                    className={`mt-1 text-[11px] ${
                      selectedBank.published === 0 ? "text-grade-pass" : "text-sub"
                    }`}
                  >
                    {selectedBank.published === 0
                      ? "该题库暂无已审核题目，请先进入题库审核通过。"
                      : `当前有 ${selectedBank.published} 道已审核题目可供随机轮询抽题。`}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="wb-exam-count">
                    题目数
                  </label>
                  <input
                    id="wb-exam-count"
                    type="number"
                    min={1}
                    max={Math.max(1, Math.min(50, maxAvailable || 50))}
                    className="input"
                    value={count}
                    onChange={(e) => {
                      const upper = Math.min(50, maxAvailable || 50);
                      setCount(Math.max(1, Math.min(upper, Number(e.target.value) || 1)));
                    }}
                    disabled={savingExam}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="wb-exam-points">
                    每题分值（可选）
                  </label>
                  <input
                    id="wb-exam-points"
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.5}
                    className="input"
                    value={points}
                    onChange={(e) => setPoints(e.target.value)}
                    placeholder="留空用题库分值"
                    disabled={savingExam}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="wb-exam-start">
                    开始时间（可选）
                  </label>
                  <input
                    id="wb-exam-start"
                    type="datetime-local"
                    className="input"
                    value={startAt}
                    onChange={(e) => setStartAt(e.target.value)}
                    disabled={savingExam}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="wb-exam-end">
                    结束时间（可选）
                  </label>
                  <input
                    id="wb-exam-end"
                    type="datetime-local"
                    className="input"
                    value={endAt}
                    onChange={(e) => setEndAt(e.target.value)}
                    disabled={savingExam}
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-btn border border-line bg-well/40 px-3 py-2 text-[12px] text-ink">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                  disabled={savingExam}
                />
                <span>创建后立即发布（学生立即可见）</span>
              </label>
              {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
              <button
                type="button"
                className="btn btn-primary w-full"
                onClick={() => void createExam()}
                disabled={
                  savingExam ||
                  props.classes.length === 0 ||
                  props.bankOptions.length === 0 ||
                  maxAvailable === 0
                }
              >
                {savingExam ? "组卷中…" : publishNow ? "创建并立即发布" : "创建考试草稿"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
