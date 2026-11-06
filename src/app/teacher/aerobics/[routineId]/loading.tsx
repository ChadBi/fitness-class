import { SkeletonShell, Sk } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="套路详情">
      <Sk className="mb-4 h-2.5 w-40" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* 与 RoutinePreview 同形：视图切换条 + 画面 + 播放控制条 */}
        <div className="card overflow-hidden">
          <div className="border-b border-line px-3 py-2">
            <Sk className="h-7 w-44 rounded-btn" />
          </div>
          <Sk className="aspect-video w-full rounded-none" />
          <div className="border-t border-line px-3 pb-2.5 pt-2">
            <Sk className="h-1.5 w-full" />
            <div className="mt-2 flex items-center gap-2">
              <Sk className="h-8 w-8 rounded-btn" />
              <Sk className="h-8 w-8 rounded-btn" />
              <Sk className="h-3 w-20" />
              <Sk className="ml-auto h-8 w-28 rounded-btn" />
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <Sk className="h-20 w-full rounded-card" />
          <Sk className="h-40 w-full rounded-card" />
          <Sk className="h-24 w-full rounded-card" />
        </div>
      </div>
    </SkeletonShell>
  );
}
