import { SkeletonShell, SkTable, SkTitle } from "@/components/skeleton";
import { adminNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="ADMIN" nav={adminNav} subtitle="加载中…">
      <SkTitle className="mb-3" />
      <SkTable rows={5} cols={6} />
    </SkeletonShell>
  );
}
