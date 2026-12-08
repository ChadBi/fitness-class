import { SkeletonShell, Sk, SkStats } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="成绩报告">
      <Sk className="mb-4 h-3.5 w-28" />
      <SkStats n={3} />
      <div className="card mb-5 space-y-3 px-5 py-4">
        <Sk className="h-3.5 w-3/4" />
        <Sk className="h-3 w-full" />
        <Sk className="h-3 w-5/6" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card space-y-2.5 px-5 py-4">
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-10 w-full" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
