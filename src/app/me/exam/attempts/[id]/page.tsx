/**
 * 学生成绩报告页：分数、AI 评语与建议、薄弱知识点、逐题解析。
 *
 * 报告懒生成：交卷事务不碰模型，第一次打开这里才调 AI；
 * 模型不可用时自动降级成静态文案，页面永远可用。
 */
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Sk } from "@/components/skeleton";
import { SectionTitle, StatStrip } from "@/components/ui";
import { requireStudentPage } from "@/lib/auth/guards";
import { computeWeakPoints, ensureExamReport, toReportDetails, type PreloadedReportInput } from "@/lib/exam/report";
import type { GradeRow } from "@/lib/exam/grade";
import { QUESTION_TYPE_LABEL } from "@/lib/exam/types";
import { prisma } from "@/lib/db";
import { studentNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

function ReportSummarySkeleton() {
  return (
    <div className="card space-y-3 px-5 py-4" aria-busy="true">
      <Sk className="h-3.5 w-3/4" />
      <Sk className="h-3.5 w-1/2" />
      <div className="space-y-2 border-t border-line pt-3">
        <Sk className="h-3 w-full" />
        <Sk className="h-3 w-5/6" />
      </div>
    </div>
  );
}

async function ReportSummaryCard({
  attemptId,
  correctCount,
  preloaded,
}: {
  attemptId: string;
  correctCount: number;
  preloaded: PreloadedReportInput;
}) {
  let report: Awaited<ReturnType<typeof ensureExamReport>> = null;
  try {
    report = await ensureExamReport(attemptId, preloaded);
  } catch (e) {
    console.warn("[exam report] 报告生成异常：", e instanceof Error ? e.message : e);
  }

  return (
    <div className="card space-y-3 px-5 py-4">
      <p className="text-[12.5px] leading-relaxed text-ink">
        {report?.summary ?? `本次共作答 ${preloaded.details.length} 题，答对 ${correctCount} 题。`}
      </p>
      {report?.suggestions && (
        <div className="whitespace-pre-line border-t border-line pt-3 text-[12px] leading-relaxed text-body">
          {report.suggestions}
        </div>
      )}
      {!report && (
        <p className="text-[11px] text-sub">详细评语暂时不可用，逐题解析与统计不受影响。</p>
      )}
    </div>
  );
}

export default async function AttemptReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireStudentPage();

  const attempt = await prisma.examAttempt.findFirst({
    where: { id, studentId: session.sid, status: "SUBMITTED" },
    select: {
      id: true,
      examId: true,
      score: true,
      totalPoints: true,
      correctCount: true,
      wrongCount: true,
      elapsedSec: true,
      submittedAt: true,
      exam: { select: { title: true } },
    },
  });
  if (!attempt) notFound();

  const [rows, saved] = await Promise.all([
    prisma.examQuestion.findMany({
      where: { examId: attempt.examId },
      orderBy: { orderNo: "asc" },
      select: { id: true, orderNo: true, points: true, snapshot: true },
    }),
    prisma.examAnswer.findMany({
      where: { attemptId: id },
      select: { examQuestionId: true, answerText: true },
    }),
  ]);

  const gradeRows: GradeRow[] = rows.map((r) => ({
    examQuestionId: r.id,
    orderNo: r.orderNo,
    points: r.points,
    snapshot: r.snapshot,
  }));
  const answerMap = new Map<string, string | null>();
  for (const a of saved) answerMap.set(a.examQuestionId, a.answerText);

  const details = toReportDetails(gradeRows, answerMap);
  const weakPoints = computeWeakPoints(details);
  const preloaded: PreloadedReportInput = {
    meta: {
      score: attempt.score ?? 0,
      totalPoints: attempt.totalPoints,
      correctCount: attempt.correctCount,
      totalCount: details.length,
    },
    weakPoints,
    details,
  };

  const rate = details.length ? Math.round((attempt.correctCount / details.length) * 100) : 0;

  return (
    <AppShell role="STUDENT" userName={session.name} subtitle={`成绩报告 · ${attempt.exam.title}`} nav={studentNav}>
      <div className="w-full space-y-5">
        <Link href="/me/exam" className="text-[11.5px] font-semibold text-brand">
          ← 返回我的考试
        </Link>

        <StatStrip
          items={[
            { label: "得分", value: attempt.score ?? 0, unit: ` / ${attempt.totalPoints}` },
            { label: "正确率", value: rate, unit: "%" },
            { label: "用时", value: Math.round((attempt.elapsedSec ?? 0) / 60), unit: "分钟" },
          ]}
        />

        <div>
          <SectionTitle title="总体评语与建议" desc="AI 依据本次逐题作答生成，仅供参考；知识点以老师讲解为准。" />
          <Suspense fallback={<ReportSummarySkeleton />}>
            <ReportSummaryCard attemptId={id} correctCount={attempt.correctCount} preloaded={preloaded} />
          </Suspense>
        </div>

        {weakPoints.length > 0 && (
          <div>
            <SectionTitle title="薄弱知识点" desc="按章节聚合错题率，优先复习排在前面的内容。" />
            <div className="card flex flex-wrap gap-2 px-5 py-4">
              {weakPoints.map((w) => (
                <span key={w.chapter} className="tag">
                  {w.chapter} · 错 {w.wrongCount}/{w.totalCount} · 正确率 {Math.round(w.accuracy * 100)}%
                </span>
              ))}
            </div>
          </div>
        )}

        <div>
          <SectionTitle title="逐题解析" desc="交卷后才会显示答案与解析。" />
          <div className="space-y-3">
            {details.map((d) => (
              <div key={d.examQuestionId} className="card px-5 py-4">
                <div className="mb-2 flex flex-wrap items-center gap-2.5">
                  <span className="text-[11px] text-sub">#{d.orderNo + 1}</span>
                  <span className="tag">{QUESTION_TYPE_LABEL[d.type]}</span>
                  <span className={`text-[11px] font-semibold ${d.isCorrect ? "text-grade-excellent" : "text-grade-fail"}`}>
                    {d.isCorrect ? "答对" : "答错"}
                  </span>
                  <span className="text-[11px] text-sub">{d.score} / {d.points} 分</span>
                  {d.chapter && <span className="text-[11px] text-sub">· {d.chapter}</span>}
                </div>
                <p className="text-[13px] leading-relaxed text-ink">{d.stem}</p>
                {d.options.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {d.options.map((o, i) => (
                      <p key={i} className="text-[11.5px] text-body">
                        {String.fromCharCode(65 + i)}. {o}
                      </p>
                    ))}
                  </div>
                )}
                <div className="mt-2.5 space-y-1 rounded-btn border border-line bg-well px-3 py-2 text-[11.5px] leading-relaxed">
                  <p>
                    <span className="text-sub">你的答案：</span>
                    <span className={d.isCorrect ? "text-grade-excellent" : "text-grade-fail"}>
                      {d.userAnswer || "未作答"}
                    </span>
                    <span className="ml-3 text-sub">正确答案：</span>
                    <span className="font-semibold text-ink">{d.correctAnswer}</span>
                  </p>
                  {d.analysis && <p className="text-sub">解析：{d.analysis}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
