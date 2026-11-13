/**
 * 学生端「我的考试」：待考 / 已考列表。
 * 守卫沿用 me/layout.tsx；学生只看自己（sid），不查任何班级聚合数据。
 */
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Empty, SectionTitle } from "@/components/ui";
import { requireStudentPage } from "@/lib/auth/guards";
import { autoCloseExpiredForClass } from "@/lib/exam/auto-close";
import { examWindow, WINDOW_LABEL } from "@/lib/exam/window";
import { prisma } from "@/lib/db";
import { studentNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function StudentExamPage() {
  const session = await requireStudentPage();
  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: { classId: true, status: true },
  });
  const classId = student?.status === "ACTIVE" ? student.classId : "__none__";
  await autoCloseExpiredForClass(classId);

  const [exams, attempts] = await Promise.all([
    prisma.exam.findMany({
      where: { classId, status: { not: "DRAFT" } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        startAt: true,
        endAt: true,
        totalPoints: true,
        _count: { select: { questions: true } },
      },
    }),
    prisma.examAttempt.findMany({
      where: { studentId: session.sid },
      select: { id: true, examId: true, status: true, score: true, totalPoints: true },
    }),
  ]);

  const byExam = new Map(attempts.map((a) => [a.examId, a]));

  return (
    <AppShell role="STUDENT" userName={session.name} subtitle="我的考试" nav={studentNav}>
      <div className="w-full space-y-5">
        <SectionTitle
          title="我的考试"
          desc="随堂测验，每人只能参加一次；进入后不限制答题时长，交卷后可查看分数与逐题解析。"
        />
        {exams.length === 0 ? (
          <Empty title="暂时没有考试" desc="老师发布考试后，这里会出现待考列表。" />
        ) : (
          <div className="card divide-y divide-line">
            {exams.map((e) => {
              const attempt = byExam.get(e.id);
              const window = examWindow(e);
              const done = attempt?.status === "SUBMITTED";
              const canEnter = !done && window === "OPEN";
              return (
                <div key={e.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-ink">{e.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                      {e._count.questions} 题 / {e.totalPoints} 分 · {done ? "已交卷" : WINDOW_LABEL[window]}
                      {done && attempt ? ` · 得分 ${attempt.score ?? 0} / ${attempt.totalPoints}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {done && attempt ? (
                      <Link href={`/me/exam/attempts/${attempt.id}`} className="btn btn-primary">
                        查看报告
                      </Link>
                    ) : canEnter ? (
                      <Link href={`/me/exam/${e.id}`} className="btn btn-primary">
                        {attempt ? "继续考试" : "开始考试"}
                      </Link>
                    ) : (
                      <span className="text-[11px] text-sub">
                        {window === "UPCOMING" ? "尚未开始" : "已结束"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
