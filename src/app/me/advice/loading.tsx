import { SkeletonShell, Sk, SkTitle } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="加载中…">
      <Sk className="mb-4 h-2.5 w-32" />
      <div className="card p-5">
        <div className="flex items-center justify-between">
          <SkTitle />
          <Sk className="h-6 w-16" />
        </div>
        <Sk className="mt-4 h-3.5 w-2/3" />
        <div className="mt-6 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Sk key={i} className="h-2.5 w-full" />
          ))}
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-btn border border-line p-3">
              <Sk className="h-2.5 w-16" />
              <Sk className="mt-2 h-2.5 w-full" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonShell>
  );
}
