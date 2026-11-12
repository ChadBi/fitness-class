/**
 * 题库详情：AI 生成 + 逐题审核。
 *
 * 生成结果一律先落 DRAFT；P2 组卷只会挑 PUBLISHED 的题。
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SectionTitle, StatStrip } from "@/components/ui";
import { GeneratePanel } from "@/components/exam/generate-panel";
import { QuestionList, type QuestionItem } from "@/components/exam/question-list";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { teacherNav } from "@/lib/nav";
import type { Difficulty, QuestionType } from "@/lib/exam/types";

export const dynamic = "force-dynamic";

function toOptions(value: unknown): string[] {
  return Array.isArray(value) ? (value as unknown[]).map(String) : [];
}

export default async function BankDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireTeacherPage();

  const bank = await prisma.questionBank.findFirst({
    where: { id, teacherId: session.uid },
    select: { id: true, title: true, materialId: true },
  });
  if (!bank) notFound();

  const [materials, questions] = await Promise.all([
    prisma.examMaterial.findMany({
      where: { teacherId: session.uid, status: "PARSED" },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, fileName: true, charCount: true },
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
      },
    }),
  ]);

  const items: QuestionItem[] = questions.map((q) => ({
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
  }));
  const draft = items.filter((q) => q.status === "DRAFT").length;
  const published = items.filter((q) => q.status === "PUBLISHED").length;

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle={`考试与题库 · ${bank.title}`}
      nav={teacherNav()}
    >
      <div className="max-w-4xl space-y-5">
        <Link href="/teacher/exam/banks" className="text-[11.5px] font-semibold text-brand">
          ← 返回题库列表
        </Link>

        <StatStrip
          items={[
            { label: "题目总数", value: items.length, unit: "道" },
            { label: "待审核", value: draft, unit: "道" },
            { label: "已审核", value: published, unit: "道" },
          ]}
        />

        <SectionTitle
          title={`题库：${bank.title}`}
          desc="选择一份已解析的资料，设置题型数量与难度；生成后逐题检查答案与解析，审核通过才能用于组卷。"
        />
        <GeneratePanel bankId={id} materials={materials} defaultMaterialId={bank.materialId} />

        <SectionTitle title="题目" desc="AI 生成的内容可能有误，发布前请教师复核。" />
        <QuestionList questions={items} />
      </div>
    </AppShell>
  );
}
