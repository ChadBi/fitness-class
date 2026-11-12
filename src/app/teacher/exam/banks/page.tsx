/** 教师端题库列表（P1）。所有查询都带 teacherId，跨教师不可见。 */
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { SectionTitle, StatStrip } from "@/components/ui";
import { BankWorkbench, type BankItem } from "@/components/exam/bank-workbench";
import { requireTeacherPage } from "@/lib/auth/guards";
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

export default async function BanksPage() {
  const session = await requireTeacherPage();

  const [banks, materials, classes, groups] = await Promise.all([
    prisma.questionBank.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, title: true, createdAt: true },
    }),
    prisma.examMaterial.findMany({
      where: { teacherId: session.uid, status: "PARSED" },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, fileName: true, charCount: true },
    }),
    prisma.classGroup.findMany({
      where: { teacherId: session.uid, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    prisma.question.groupBy({
      by: ["bankId", "status"],
      where: { bank: { teacherId: session.uid } },
      _count: { _all: true },
    }),
  ]);

  const stats = new Map<string, { draft: number; published: number; retired: number }>();
  for (const g of groups) {
    const cur = stats.get(g.bankId) ?? { draft: 0, published: 0, retired: 0 };
    if (g.status === "DRAFT") cur.draft = g._count._all;
    else if (g.status === "PUBLISHED") cur.published = g._count._all;
    else cur.retired = g._count._all;
    stats.set(g.bankId, cur);
  }

  const items: BankItem[] = banks.map((b) => ({
    id: b.id,
    title: b.title,
    ...(stats.get(b.id) ?? { draft: 0, published: 0, retired: 0 }),
    createdAtLabel: TIME_FMT.format(b.createdAt),
  }));
  const draft = items.reduce((s, b) => s + b.draft, 0);
  const published = items.reduce((s, b) => s + b.published, 0);

  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="考试与题库 · 题库列表" nav={teacherNav()}>
      <div className="max-w-4xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/teacher/exam" className="text-[11.5px] font-semibold text-brand">
            ← 返回资料页
          </Link>
        </div>

        <StatStrip
          items={[
            { label: "题库", value: items.length, unit: "个" },
            { label: "草稿题", value: draft, unit: "道" },
            { label: "已审核", value: published, unit: "道" },
          ]}
        />

        <SectionTitle
          title="题库"
          desc="题库与资料一样归你自己所有，可发布到你带的任意班级；题目必须先审核通过才能用于组卷。"
        />
        <BankWorkbench banks={items} materials={materials} classes={classes} />
      </div>
    </AppShell>
  );
}
