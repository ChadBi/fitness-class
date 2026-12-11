/** 管理员考试概览（不限班级），可进入现有考试工作台组卷、发布与查看结果。 */
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Empty, SectionTitle, StatStrip } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/guards";
import { examWindow, WINDOW_LABEL } from "@/lib/exam/window";
import { prisma } from "@/lib/db";
import { adminNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

const TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour12: false,
});

export default async function AdminExamPage() {
  const session = await requireAdminPage();

  const exams = await prisma.exam.findMany({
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
      class: { select: { name: true, teacher: { select: { displayName: true } } } },
      _count: { select: { attempts: true, questions: true } },
    },
  });

  const published = exams.filter((e) => e.status !== "DRAFT").length;
  const attempts = exams.reduce((s, e) => s + e._count.attempts, 0);

  return (
    <AppShell
      role="ADMIN"
      userName={session.name}
      subtitle="考试概览 · 全校"
      nav={adminNav}
      actions={<Link href="/teacher/exam" className="btn-primary py-1.5 text-[12px]">进入考试工作台</Link>}
    >
      <div className="w-full space-y-5">
        <StatStrip
          items={[
            { label: "考试", value: exams.length, unit: "场" },
            { label: "已发布", value: published, unit: "场" },
            { label: "累计答卷", value: attempts, unit: "份" },
          ]}
        />
        <SectionTitle
          title="全部考试"
          desc="点击右侧「查看结果」可跨教师查看成绩与作答统计；组卷、发布和题库维护请进入考试工作台。"
        />
        {exams.length === 0 ? (
          <Empty title="还没有考试" desc="教师组卷并发布后，这里会出现记录。" />
        ) : (
          <div className="card divide-y divide-line">
            {exams.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-ink">{e.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-sub">
                    {e.class.name} · {e.class.teacher.displayName} · {e._count.questions} 题 / {e.totalPoints} 分 ·{" "}
                    {e._count.attempts} 人已考 · {TIME_FMT.format(e.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-[11px] text-sub">{WINDOW_LABEL[examWindow(e)]}</span>
                  <Link
                    href={`/teacher/exam/exams/${e.id}`}
                    className="text-[11.5px] font-semibold text-brand hover:underline"
                  >
                    查看结果 →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
