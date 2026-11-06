import { SkeletonShell, Sk, SkStats, SkTitle } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="加载中…">
      <SkStats />
      <SkTitle className="mb-3" />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card overflow-hidden">
            <div className="border-b border-line px-4 py-3.5">
              <Sk className="h-3.5 w-28" />
              <Sk className="mt-2 h-2.5 w-40" />
            </div>
            <div className="grid grid-cols-3 divide-x divide-line">
              {Array.from({ length: 3 }).map((__, j) => (
                <div key={j} className="px-3 py-3">
                  <Sk className="h-2 w-8" />
                  <Sk className="mt-2 h-4 w-12" />
                </div>
              ))}
            </div>
            <div className="border-t border-line bg-well/60 px-4 py-2">
              <Sk className="h-2 w-32" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
