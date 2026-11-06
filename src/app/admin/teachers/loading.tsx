import { SkeletonShell, Sk, SkStats, SkTable, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <SkStats />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SkTitle className="mb-3.5" />
          <SkTable rows={5} cols={5} />
        </div>
        <div>
          <SkTitle className="mb-3.5" />
          <div className="card space-y-3 p-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i}>
                <Sk className="h-2.5 w-12" />
                <Sk className="mt-2 h-9 w-full" />
              </div>
            ))}
            <Sk className="h-12 w-full" />
            <Sk className="h-9 w-full" />
          </div>
        </div>
      </div>
    </SkeletonShell>
  );
}
