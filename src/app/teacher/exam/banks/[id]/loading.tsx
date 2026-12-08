import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="题库详情">
      <Sk className="mb-4 h-4 w-28" />
      <div className="card mb-5 space-y-3 px-5 py-4">
        <Sk className="h-5 w-48" />
        <Sk className="h-3 w-80" />
      </div>
      <SkTable rows={6} cols={5} />
    </SkeletonShell>
  );
}
