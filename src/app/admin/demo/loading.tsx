import { SkeletonShell, Sk, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <div className="card p-5">
        <SkTitle />
        <Sk className="mt-2 h-2.5 w-2/3" />
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i}>
              <Sk className="h-2.5 w-16" />
              <Sk className="mt-2 h-9 w-full" />
            </div>
          ))}
        </div>
        <Sk className="mt-4 h-8 w-28" />
      </div>
    </SkeletonShell>
  );
}
