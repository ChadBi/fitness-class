import { SkeletonShell, Sk, SkTable, SkTitle } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="加载中…">
      <div className="card mb-4 px-5 py-4">
        <Sk className="h-2.5 w-40" />
        <div className="mt-2 flex items-end gap-3">
          <Sk className="h-10 w-28" />
          <Sk className="h-5 w-14" />
        </div>
      </div>
      <SkTitle className="mb-3" />
      <SkTable rows={7} cols={6} />
    </SkeletonShell>
  );
}
