import { SkeletonShell, Sk, SkTitle } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default async function Loading({ params }: { params: Promise<{ classId: string }> }) {
  // params 在部分版本可能不传，用可选链兜底，避免骨架屏本身报错
  const classId = (await params)?.classId;

  return (
    <SkeletonShell role="TEACHER" nav={teacherNav(classId)} subtitle="加载中…">
      <Sk className="mb-4 h-2.5 w-40" />
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="card p-5">
            <SkTitle />
            <Sk className="mt-2 h-2.5 w-3/4" />
            <Sk className="mt-5 h-20 w-full" />
            <Sk className="mt-3 h-8 w-28" />
          </div>
        ))}
      </div>
    </SkeletonShell>
  );
}
