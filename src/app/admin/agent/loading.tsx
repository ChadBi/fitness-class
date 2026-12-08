import { SkeletonShell, Sk } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="AI 管理助手（只读）">
      <div className="grid gap-4 lg:grid-cols-4">
        <div className="card h-[480px] p-4">
          <Sk className="mb-3 h-5 w-24" />
          <Sk className="h-8 w-full" />
        </div>
        <div className="card h-[480px] p-4 lg:col-span-3">
          <Sk className="mb-3 h-16 w-full" />
          <Sk className="h-24 w-full" />
        </div>
      </div>
    </SkeletonShell>
  );
}
