/** 题库详情（v2）：关联资料 + 任务化 AI 出题 + 逐题审核。 */
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BankDetail, type BankQuestion } from "@/components/exam/bank-detail";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listActiveJobs } from "@/lib/exam/generation";
import { adminNav, teacherNav } from "@/lib/nav";
import type { Difficulty, QuestionType } from "@/lib/exam/types";

export const dynamic = "force-dynamic";

function toOptions(value: unknown): string[] {
  return Array.isArray(value) ? (value as unknown[]).map(String) : [];
}

export default async function BankDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireTeacherPage();
  const isAdmin = session.role === "ADMIN";

  const bank = await prisma.questionBank.findFirst({
    where: {
      id,
      ...(isAdmin ? {} : { teacherId: session.uid }),
    },
    select: { id: true, title: true },
  });
  if (!bank) notFound();

  const [materials, links, questions, jobs] = await Promise.all([
    prisma.kbDocument.findMany({
      where: {
        status: "PARSED",
        ...(isAdmin
          ? {}
          : { OR: [{ ownerId: session.uid, scope: "TEACHER_PRIVATE" as const }, { scope: "PUBLIC" as const }] }),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, fileName: true, charCount: true, scope: true },
    }),
    prisma.questionBankMaterial.findMany({
      where: { bankId: id },
      select: { materialId: true },
    }),
    prisma.question.findMany({
      where: { bankId: id },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        type: true,
        stem: true,
        options: true,
        answer: true,
        analysis: true,
        difficulty: true,
        chapter: true,
        points: true,
        status: true,
        materialId: true,
      },
    }),
    listActiveJobs(id, session.uid, isAdmin),
  ]);

  const linked = new Set(links.map((l) => l.materialId));
  const items: BankQuestion[] = questions.map((q) => ({
    id: q.id,
    type: q.type as QuestionType,
    stem: q.stem,
    options: toOptions(q.options),
    answer: q.answer,
    analysis: q.analysis,
    difficulty: q.difficulty as Difficulty,
    chapter: q.chapter,
    points: q.points,
    status: q.status,
    materialId: q.materialId,
  }));

  return (
    <AppShell
      role={session.role}
      userName={session.name}
      subtitle={`考试与题库 · ${bank.title}`}
      nav={isAdmin ? adminNav : teacherNav()}
    >
      <BankDetail
        bankId={id}
        bankTitle={bank.title}
        materials={materials.map((m) => ({ ...m, linked: linked.has(m.id) }))}
        questions={items}
        activeJob={jobs[0] ?? null}
      />
    </AppShell>
  );
}
