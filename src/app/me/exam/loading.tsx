import { SkeletonShell, Sk } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="我的考试">
      <Sk className="mb-2 h-4 w-28" />
      <Sk className="mb-5 h-3 w-72" />
      <div className="card divide-y divide-line">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 px-5 py-3.5">
            <div className="space-y-2">
              <Sk className="h-3.5 w-48" />
              <Sk className="h-2.5 w-64" />
            </div>
            <Sk className="h-8 w-20" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
