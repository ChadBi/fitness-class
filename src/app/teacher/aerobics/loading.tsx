import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="健美操训练管理">
      <Sk className="mb-2 h-5 w-28" />
      <Sk className="mb-6 h-2.5 w-80" />
      <div className="mb-6 grid grid-cols-3 gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card px-4 py-3.5">
            <Sk className="h-2.5 w-14" />
            <Sk className="mt-2.5 h-6 w-16" />
          </div>
        ))}
      </div>
      <SkTable rows={3} cols={6} />
      <div className="mt-6" />
      <SkTable rows={5} cols={6} />
    </SkeletonShell>
  );
}
