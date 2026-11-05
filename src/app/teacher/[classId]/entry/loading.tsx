import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default async function Loading({ params }: { params: Promise<{ classId: string }> }) {
  // params 在部分版本可能不传，用可选链兜底，避免骨架屏本身报错
  const classId = (await params)?.classId;

  return (
    <SkeletonShell role="TEACHER" nav={teacherNav(classId)} subtitle="加载中…">
      <div className="mb-4 flex items-center justify-between">
        <Sk className="h-2.5 w-40" />
        <div className="flex gap-2">
          <Sk className="h-7 w-16" />
          <Sk className="h-7 w-20" />
        </div>
      </div>
      <SkTable rows={10} cols={7} />
    </SkeletonShell>
  );
}
