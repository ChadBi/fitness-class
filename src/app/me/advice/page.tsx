import { SubmitButton } from "@/components/submit-button";
import { Suspense } from "react";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { studentNav } from "@/lib/nav";
import { AdviceCard, AdviceSkeleton } from "@/components/advice-card";
import { Empty } from "@/components/ui";
import { getOrCreateAdvice } from "@/lib/ai/advice";
import { regenerateMyAdvice } from "./actions";

/**
 * 建议正文单独抽成组件，放进 Suspense。
 * 这样页面外壳先流式输出，AI 那 10 秒不会挡住整个页面。
 */
async function AdviceBody({ studentId, batchId }: { studentId: string; batchId: string }) {
  const res = await getOrCreateAdvice(studentId, batchId);

  if (!res) return <Empty title="生成失败" desc="请稍后重试，或联系老师。" />;

  return (
    <AdviceCard
      advice={res.content}
      fromCache={res.fromCache}
      fallbackReason={res.fallbackReason}
      regenerate={
        <form action={regenerateMyAdvice}>
          <input type="hidden" name="batchId" value={batchId} />
          <SubmitButton className="btn-ghost py-1.5 text-[12px]" pendingText="生成中…">
            重新生成
          </SubmitButton>
        </form>
      }
    />
  );
}

export default async function MyAdvice() {
  const session = await requireStudentPage();

  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: { id: true, name: true, classId: true, class: { select: { name: true } } },
  });

  if (!student) {
    return (
      <AppShell role="STUDENT" userName={session.name} nav={studentNav}>
        <Empty title="未找到学生档案" />
      </AppShell>
    );
  }

  // 批次 + 成绩一次查询拿到（按批次日期倒序取最新）
  const result = await prisma.batchResult.findFirst({
    where: {
      studentId: student.id,
      batch: { classId: student.classId, status: "ACTIVE" },
    },
    orderBy: { batch: { testDate: "desc" } },
    select: { grade: true, batch: { select: { id: true, name: true } } },
  });

  const batch = result?.batch ?? null;

  if (!batch || !result) {
    return (
      <AppShell
        role="STUDENT"
        userName={session.name}
        subtitle={student.class.name}
        nav={studentNav}
      >
        <Empty title="还没有成绩" desc="老师录入并保存成绩后，这里会生成针对你薄弱项的训练建议。" />
      </AppShell>
    );
  }

  if (result.grade === "免测") {
    return (
      <AppShell
        role="STUDENT"
        userName={session.name}
        subtitle={student.class.name}
        nav={studentNav}
      >
        <Empty
          title="本次为免测"
          desc="免测不计入总分，因此没有生成训练建议。如需恢复训练，请先咨询老师或医生。"
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      role="STUDENT"
      userName={session.name}
      subtitle={`${student.class.name} · ${batch.name}`}
      nav={studentNav}
    >
      <div className="mb-4 flex items-center gap-2 text-[12px] text-sub print:hidden">
        <Link href="/me" className="transition-colors hover:text-brand">
          我的成绩
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">我的建议</span>
      </div>

      <Suspense fallback={<AdviceSkeleton />}>
        <AdviceBody studentId={student.id} batchId={batch.id} />
      </Suspense>
    </AppShell>
  );
}
