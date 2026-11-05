import { SkeletonShell, Sk, SkTitle } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default async function Loading({
  params,
}: {
  params: Promise<{ classId: string; studentId: string }>;
}) {
  const classId = (await params)?.classId;

  return (
    <SkeletonShell role="TEACHER" nav={teacherNav(classId)} subtitle="加载中…">
      <Sk className="mb-4 h-2.5 w-52" />

      <div className="card mb-4 overflow-hidden">
        <div className="flex items-end justify-between px-5 py-4">
          <div>
            <Sk className="h-4 w-24" />
            <Sk className="mt-2 h-2.5 w-40" />
          </div>
          <Sk className="h-8 w-20" />
        </div>
        <div className="grid grid-cols-2 divide-x divide-line border-t border-line sm:grid-cols-4 lg:grid-cols-8">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="border-b border-line px-3 py-2.5">
              <Sk className="h-2 w-10" />
              <Sk className="mt-1.5 h-3.5 w-12" />
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5">
        <SkTitle />
        <Sk className="mt-3 h-3 w-2/3" />
        <div className="mt-5 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Sk key={i} className="h-2.5 w-full" />
          ))}
        </div>
      </div>
    </SkeletonShell>
  );
}
