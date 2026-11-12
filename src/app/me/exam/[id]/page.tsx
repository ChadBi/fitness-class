/** 学生答题页：具体数据由 AnswerSheet 调接口获取（含断点续答与答案裁剪）。 */
import { AppShell } from "@/components/app-shell";
import { AnswerSheet } from "@/components/exam/answer-sheet";
import { requireStudentPage } from "@/lib/auth/guards";
import { studentNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function TakeExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireStudentPage();

  return (
    <AppShell role="STUDENT" userName={session.name} subtitle="答题" nav={studentNav}>
      <div className="mx-auto max-w-3xl">
        <AnswerSheet examId={id} />
      </div>
    </AppShell>
  );
}
