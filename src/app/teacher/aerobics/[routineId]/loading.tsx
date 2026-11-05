import { SkeletonShell, Sk } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="套路详情">
      <Sk className="mb-4 h-2.5 w-40" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Sk className="aspect-video w-full rounded-card" />
        <div className="space-y-3">
          <Sk className="h-20 w-full rounded-card" />
          <Sk className="h-40 w-full rounded-card" />
        </div>
      </div>
    </SkeletonShell>
  );
}
