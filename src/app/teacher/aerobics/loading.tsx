import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="健美操训练管理">
      <Sk className="mb-2 h-5 w-28" />
      <Sk className="mb-6 h-2.5 w-80" />
      {/* 与 StatStrip 同形：一整条卡片，靠分隔线切三格 */}
      <div className="card mb-6 grid grid-cols-3 divide-x divide-line overflow-hidden">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="px-5 py-4">
            <Sk className="h-2.5 w-14" />
            <Sk className="mt-3 h-7 w-16" />
          </div>
        ))}
      </div>
      <div className="mb-7">
        <SkTable rows={3} cols={6} />
      </div>
      <SkTable rows={5} cols={6} />
    </SkeletonShell>
  );
}
