import { SkeletonShell, Sk, SkStats, SkTable, SkTitle } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default async function Loading({ params }: { params: Promise<{ classId: string }> }) {
  // params 在部分版本可能不传，用可选链兜底，避免骨架屏本身报错
  const classId = (await params)?.classId;

  return (
    <SkeletonShell role="TEACHER" nav={teacherNav(classId)} subtitle="加载中…">
      <div className="mb-4 flex items-center justify-between">
        <Sk className="h-2.5 w-40" />
        <Sk className="h-7 w-20" />
      </div>

      <SkStats />

      {/* 简报位 */}
      <div className="card mb-4 px-5 py-4">
        <Sk className="h-2.5 w-56" />
        <Sk className="mt-3 h-3.5 w-2/3" />
        <Sk className="mt-2 h-3 w-full" />
        <Sk className="mt-2 h-3 w-5/6" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="card p-4 lg:col-span-2">
          <SkTitle className="mb-4" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Sk key={i} className="h-2.5 w-full" />
            ))}
          </div>
        </div>
        <div className="card p-4 lg:col-span-3">
          <SkTitle className="mb-4" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Sk key={i} className="h-2.5 w-full" />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <SkTitle className="mb-3" />
        <SkTable rows={6} cols={6} />
      </div>
    </SkeletonShell>
  );
}
