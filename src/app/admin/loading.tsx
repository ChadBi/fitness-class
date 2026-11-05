import { SkeletonShell, Sk, SkStats, SkTable, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <SkStats />
      <SkTitle className="mb-3" />
      <SkTable rows={6} cols={5} />
    </SkeletonShell>
  );
}
