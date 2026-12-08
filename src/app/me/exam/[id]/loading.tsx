import { SkeletonShell, Sk } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="答题">
      <div className="space-y-4">
        <div className="card space-y-2 px-5 py-4">
          <Sk className="h-5 w-48" />
          <Sk className="h-3 w-72" />
        </div>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card space-y-3 px-5 py-4">
            <Sk className="h-3.5 w-3/4" />
            <Sk className="h-8 w-full" />
            <Sk className="h-8 w-full" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
