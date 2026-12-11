import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="知识库管理 · 全部文档">
      <div className="card mb-5 flex items-center justify-between px-5 py-4">
        <div className="space-y-2">
          <Sk className="h-4 w-48" />
          <Sk className="h-3 w-72" />
        </div>
        <Sk className="h-9 w-28" />
      </div>
      <SkTable rows={5} cols={4} />
    </SkeletonShell>
  );
}
