import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { teacherNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="TEACHER" nav={teacherNav()} subtitle="共享知识库">
      <div className="card mb-5 flex items-center justify-between px-5 py-4">
        <div className="space-y-2">
          <Sk className="h-4 w-48" />
          <Sk className="h-3 w-72" />
        </div>
        <Sk className="h-9 w-28" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SkTable rows={5} cols={4} />
        </div>
        <div className="card space-y-3 px-5 py-4">
          <Sk className="h-4 w-32" />
          <Sk className="h-9 w-full" />
        </div>
      </div>
    </SkeletonShell>
  );
}
