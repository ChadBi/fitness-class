import { SkeletonShell, Sk, SkStats, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <div className="max-w-3xl space-y-4">
        {/* SkStats 自带 mb-6，这里抵消掉，与页面 space-y-4 节奏一致 */}
        <div className="-mb-2">
          <SkStats n={3} />
        </div>
        <div className="card overflow-hidden">
          <div className="flex items-start gap-3 border-b border-line px-5 py-4">
            <Sk className="h-8 w-8 rounded-btn" />
            <div className="flex-1">
              <SkTitle />
              <Sk className="mt-2 h-2.5 w-2/3" />
            </div>
          </div>
          <div className="space-y-4 px-5 py-4">
            <div className="grid grid-cols-3 gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i}>
                  <Sk className="h-2.5 w-16" />
                  <Sk className="mt-2 h-9 w-full" />
                </div>
              ))}
            </div>
            <Sk className="h-14 w-full" />
            <Sk className="h-9 w-28" />
          </div>
        </div>
      </div>
    </SkeletonShell>
  );
}
