/** 教师端考试工作台（v2）：统计条 → 最近考试 → 左资料 / 右题库。 */
import { AppShell } from "@/components/app-shell";
import {
  ExamWorkbench,
  type WorkbenchBank,
  type WorkbenchExam,
} from "@/components/exam/workbench";
import type { MaterialItem } from "@/components/exam/material-list";
import { requireTeacherPage } from "@/lib/auth/guards";
import { autoCloseExpiredExams } from "@/lib/exam/auto-close";
import { cleanupLegacyOriginals } from "@/lib/exam/legacy-cleanup";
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

export default async function TeacherExamPage() {
  const session = await requireTeacherPage();
  // 到期考试惰性收卷：先写状态再查列表，教师看到的就是最终结果
  await autoCloseExpiredExams(session.uid);
  // v2 迁移前留下的原件在这里按教师惰性清理，解析成功才删
  await cleanupLegacyOriginals(session.uid);

  const [materials, banks, exams, classes, groups] = await Promise.all([
    prisma.examMaterial.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        fileName: true,
        sizeBytes: true,
        charCount: true,
        status: true,
        parseError: true,
        relPath: true,
        createdAt: true,
        _count: { select: { banks: true } },
      },
    }),
    prisma.questionBank.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        createdAt: true,
        _count: { select: { materials: true } },
      },
    }),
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
    prisma.question.groupBy({
      by: ["bankId", "status"],
      where: { bank: { teacherId: session.uid } },
      _count: { _all: true },
    }),
  ]);

  const statsByBank = new Map<string, { draft: number; published: number; retired: number }>();
  for (const g of groups) {
    const cur = statsByBank.get(g.bankId) ?? { draft: 0, published: 0, retired: 0 };
    if (g.status === "DRAFT") cur.draft = g._count._all;
    else if (g.status === "PUBLISHED") cur.published = g._count._all;
    else cur.retired = g._count._all;
    statsByBank.set(g.bankId, cur);
  }

  const materialItems: MaterialItem[] = materials.map((m) => ({
    id: m.id,
    fileName: m.fileName,
    sizeBytes: m.sizeBytes,
    charCount: m.charCount,
    status: m.status,
    parseError: m.parseError,
    linkedBanks: m._count.banks,
    canRetry: m.status === "FAILED" && !!m.relPath,
    createdAtLabel: TIME_FMT.format(m.createdAt),
  }));

  const bankItems: WorkbenchBank[] = banks.map((b) => ({
    id: b.id,
    title: b.title,
    materialCount: b._count.materials,
    ...(statsByBank.get(b.id) ?? { draft: 0, published: 0, retired: 0 }),
    createdAtLabel: TIME_FMT.format(b.createdAt),
  }));

  const examItems: WorkbenchExam[] = exams.map((e) => ({
    id: e.id,
    title: e.title,
    className: e.class.name,
    status: e.status,
    windowLabel: WINDOW_LABEL[examWindow(e)],
    questionCount: e._count.questions,
    totalPoints: e.totalPoints,
    attemptCount: e._count.attempts,
    createdAtLabel: TIME_FMT.format(e.createdAt),
  }));

  const publishedTotal = bankItems.reduce((s, b) => s + b.published, 0);

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle="考试与题库 · 工作台"
      nav={teacherNav()}
    >
      <ExamWorkbench
        materialItems={materialItems}
        banks={bankItems}
        exams={examItems}
        classes={classes}
        bankOptions={bankItems.map((b) => ({ id: b.id, title: b.title, published: b.published }))}
        stats={{
          materials: materials.length,
          parsed: materials.filter((m) => m.status === "PARSED").length,
          chars: materials.reduce((s, m) => s + m.charCount, 0),
          banks: bankItems.length,
          published: publishedTotal,
        }}
      />
    </AppShell>
  );
}
