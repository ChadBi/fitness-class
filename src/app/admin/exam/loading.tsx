import { SkeletonShell, Sk, SkStats } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="考试概览 · 只读">
      <SkStats n={3} />
      <Sk className="mb-3 h-4 w-28" />
      <div className="card divide-y divide-line">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div className="space-y-2">
              <Sk className="h-3.5 w-48" />
              <Sk className="h-2.5 w-72" />
            </div>
            <Sk className="h-3 w-16" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
