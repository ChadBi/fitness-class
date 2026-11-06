import { SkeletonShell, Sk, SkTitle } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="加载中…">
      <div className="max-w-2xl space-y-4">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="card p-5">
            <SkTitle />
            <Sk className="mt-2 h-2.5 w-2/3" />
            <div className="mt-4 space-y-2.5">
              {Array.from({ length: 4 }).map((__, j) => (
                <Sk key={j} className="h-2.5 w-full" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
