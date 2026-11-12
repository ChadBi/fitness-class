/** 教师端：考试列表 + 组卷 + 发布/结束。 */
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { SectionTitle, StatStrip } from "@/components/ui";
import { ExamActions } from "@/components/exam/exam-actions";
import { ExamCreateForm, type ExamBankOption, type ExamClassOption } from "@/components/exam/exam-create-form";
import { requireTeacherPage } from "@/lib/auth/guards";
import { examWindow, WINDOW_LABEL } from "@/lib/exam/window";
import { prisma } from "@/lib/db";
import { teacherNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

const TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default async function ExamsPage() {
  const session = await requireTeacherPage();

  const [exams, classes, banks, publishedGroups] = await Promise.all([
    prisma.exam.findMany({
      where: { class: { teacherId: session.uid } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        status: true,
        startAt: true,
        endAt: true,
        totalPoints: true,
        createdAt: true,
        class: { select: { name: true } },
        _count: { select: { questions: true, attempts: true } },
      },
    }),
    prisma.classGroup.findMany({
      where: { teacherId: session.uid, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    prisma.questionBank.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true },
    }),
    prisma.question.groupBy({
      by: ["bankId"],
      where: { bank: { teacherId: session.uid }, status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);

  const publishedCount = new Map(publishedGroups.map((g) => [g.bankId, g._count._all]));
  const bankOptions: ExamBankOption[] = banks.map((b) => ({
    id: b.id,
    title: b.title,
    published: publishedCount.get(b.id) ?? 0,
  }));
  const classOptions: ExamClassOption[] = classes;
  const submitted = exams.reduce((s, e) => s + e._count.attempts, 0);
  const open = exams.filter((e) => examWindow(e) === "OPEN").length;

  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="考试与题库 · 考试" nav={teacherNav()}>
      <div className="max-w-4xl space-y-5">
        <Link href="/teacher/exam" className="text-[11.5px] font-semibold text-brand">
          ← 返回资料页
        </Link>

        <StatStrip
          items={[
            { label: "考试", value: exams.length, unit: "场" },
            { label: "进行中", value: open, unit: "场" },
            { label: "累计答卷", value: submitted, unit: "份" },
          ]}
        />

        <SectionTitle
          title="新建考试"
          desc="只从已审核题目抽题；考试发布后学生才能看到，进入后不限制答题时长。"
        />
        <ExamCreateForm classes={classOptions} banks={bankOptions} />

        <SectionTitle title="考试列表" desc="未发布的考试可以修改前先在题库页审核题目；结束后未交卷的答卷会自动提交。" />
        <div className="card divide-y divide-line">
          {exams.length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-sub">还没有考试，先在上面组一份卷。</p>
          ) : (
            exams.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{e.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    {e.class.name} · {e._count.questions} 题 / {e.totalPoints} 分 · {e._count.attempts} 人已考 ·{" "}
                    {WINDOW_LABEL[examWindow(e)]} · {TIME_FMT.format(e.createdAt)}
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
      </div>
    </AppShell>
  );
}
