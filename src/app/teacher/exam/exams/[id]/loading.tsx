import { SkeletonShell, Sk, SkStats, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="考试结果">
      <Sk className="mb-4 h-4 w-28" />
      <SkStats n={4} />
      <SkTable rows={6} cols={5} />
    </SkeletonShell>
  );
}
