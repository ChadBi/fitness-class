import { SkeletonShell, Sk, SkTable, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <SkTitle className="mb-2" />
      <Sk className="mb-5 h-2.5 w-80 max-w-full" />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <Sk key={i} className="h-7 w-24 rounded-btn" />
        ))}
      </div>
      <SkTable rows={8} cols={4} />
    </SkeletonShell>
  );
}
