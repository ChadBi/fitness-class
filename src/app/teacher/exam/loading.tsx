import { SkeletonShell, Sk, SkStats, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="考试与题库 · 工作台">
      <SkStats n={4} />
      <div className="mb-6 space-y-3">
        <Sk className="h-4 w-28" />
        <SkTable rows={4} cols={5} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkTable rows={4} cols={4} />
        <SkTable rows={4} cols={4} />
      </div>
    </SkeletonShell>
  );
}
