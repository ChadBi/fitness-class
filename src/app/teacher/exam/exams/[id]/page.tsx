/**
 * 教师端考试结果：分数分布、逐题正确率、学生成绩。
 * TEACHER 仅可读本班数据（class.teacherId 校验）；ADMIN 可跨教师查看。
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SectionTitle, StatStrip } from "@/components/ui";
import { requireTeacherPage } from "@/lib/auth/guards";
import { questionSnapshotSchema } from "@/lib/exam/types";
import { examWindow, WINDOW_LABEL } from "@/lib/exam/window";
import { prisma } from "@/lib/db";
import { adminNav, teacherNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

const TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function stemOf(snapshot: unknown): string {
  const parsed = questionSnapshotSchema.safeParse(snapshot);
  return parsed.success ? parsed.data.stem.slice(0, 40) : "（题目数据异常）";
}

export default async function ExamResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireTeacherPage();

  const exam = await prisma.exam.findFirst({
    where: {
      id,
      ...(session.role === "ADMIN" ? {} : { class: { teacherId: session.uid } }),
    },
    select: {
      id: true,
      title: true,
      status: true,
      startAt: true,
      endAt: true,
      totalPoints: true,
      class: { select: { name: true } },
    },
  });
  if (!exam) notFound();

  const [rows, attempts] = await Promise.all([
    prisma.examQuestion.findMany({
      where: { examId: id },
      orderBy: { orderNo: "asc" },
      select: { id: true, orderNo: true, points: true, snapshot: true },
    }),
    prisma.examAttempt.findMany({
      where: { examId: id, status: "SUBMITTED" },
      orderBy: { score: "desc" },
      select: {
        id: true,
        score: true,
        totalPoints: true,
        correctCount: true,
        elapsedSec: true,
        submittedAt: true,
        student: { select: { name: true, studentNo: true } },
        answers: { select: { examQuestionId: true, isCorrect: true } },
      },
    }),
  ]);

  const total = attempts.length;
  const avg = total ? attempts.reduce((s, a) => s + (a.score ?? 0), 0) / total : 0;
  const pass = total
    ? attempts.filter((a) => a.totalPoints > 0 && (a.score ?? 0) / a.totalPoints >= 0.6).length
    : 0;

  const buckets = [
    { label: "0–59%", min: 0, max: 60, count: 0 },
    { label: "60–69%", min: 60, max: 70, count: 0 },
    { label: "70–79%", min: 70, max: 80, count: 0 },
    { label: "80–89%", min: 80, max: 90, count: 0 },
    { label: "90–100%", min: 90, max: 101, count: 0 },
  ];
  for (const a of attempts) {
    const pct = a.totalPoints > 0 ? ((a.score ?? 0) / a.totalPoints) * 100 : 0;
    const b = buckets.find((x) => pct >= x.min && pct < x.max);
    if (b) b.count += 1;
  }
  const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

  const questionStats = rows.map((r) => {
    let correct = 0;
    for (const a of attempts) {
      if (a.answers.some((x) => x.examQuestionId === r.id && x.isCorrect === true)) correct += 1;
    }
    return {
      id: r.id,
      orderNo: r.orderNo,
      stem: stemOf(r.snapshot),
      correct,
      rate: total ? Math.round((correct / total) * 100) : 0,
    };
  });

  return (
    <AppShell
      role={session.role}
      userName={session.name}
      subtitle={`考试结果 · ${exam.title}`}
      nav={session.role === "ADMIN" ? adminNav : teacherNav()}
    >
      <div className="w-full space-y-5">
        <Link href="/teacher/exam/exams" className="text-[11.5px] font-semibold text-brand">
          ← 返回考试列表
        </Link>

        <StatStrip
          items={[
            { label: "已交卷", value: total, unit: "人" },
            { label: "平均分", value: avg.toFixed(1), unit: "分" },
            { label: "及格率", value: total ? Math.round((pass / total) * 100) : 0, unit: "%" },
          ]}
        />
        <p className="text-[11px] text-sub">
          {exam.class.name} · 满分 {exam.totalPoints} · {WINDOW_LABEL[examWindow(exam)]}
          {exam.endAt ? ` · 开放截止 ${TIME_FMT.format(exam.endAt)}` : ""}
        </p>

        <div>
          <SectionTitle title="分数分布" desc="按得分率分档，只看本班已交卷的答卷。" />
          <div className="card space-y-2.5 px-5 py-4">
            {buckets.map((b) => (
              <div key={b.label} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-[11px] text-sub">{b.label}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-well">
                  <div
                    className="h-full rounded-full bg-brand/70"
                    style={{ width: `${(b.count / maxBucket) * 100}%` }}
                  />
                </div>
                <span className="w-8 shrink-0 text-right text-[11px] text-ink">{b.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <SectionTitle title="逐题正确率" desc="找出全班普遍答错的题，回头复核题目或讲解。" />
          <div className="card divide-y divide-line">
            {questionStats.length === 0 && <p className="px-5 py-6 text-center text-[12px] text-sub">试卷没有题目。</p>}
            {questionStats.map((q) => (
              <div key={q.id} className="flex items-center gap-3 px-5 py-3">
                <span className="w-7 shrink-0 text-[11px] text-sub">#{q.orderNo + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{q.stem}</span>
                <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-well sm:block">
                  <div className="h-full rounded-full bg-brand/70" style={{ width: `${q.rate}%` }} />
                </div>
                <span className="w-24 shrink-0 text-right text-[11px] text-sub">
                  {q.correct}/{total} · {q.rate}%
                </span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <SectionTitle title="学生成绩" desc="按分数排序；考试不设补考，每人只有一份答卷。" />
          <div className="card divide-y divide-line">
            {attempts.length === 0 && <p className="px-5 py-8 text-center text-[12px] text-sub">还没有人交卷。</p>}
            {attempts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-semibold text-ink">{a.student.name}</p>
                  <p className="mt-0.5 text-[11px] text-sub">
                    {a.student.studentNo} · 答对 {a.correctCount} 题 · 用时 {Math.round((a.elapsedSec ?? 0) / 60)} 分钟
                    {a.submittedAt ? ` · ${TIME_FMT.format(a.submittedAt)}` : ""}
                  </p>
                </div>
                <span className="num shrink-0 text-[18px] text-ink">
                  {a.score ?? 0}
                  <span className="ml-0.5 text-[11px] text-sub">/ {a.totalPoints}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
