import { SkeletonShell, Sk, SkTable, SkTitle } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

/** 与成绩英雄区同尺寸：大号总分 + 标尺 + 三格指标，加载完成时不跳动 */
export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="加载中…">
      <div className="card mb-4 grid gap-5 px-5 pb-5 pt-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:gap-8">
        <div>
          <Sk className="h-2.5 w-40" />
          <div className="mt-2 flex items-end gap-3">
            <Sk className="h-[62px] w-40 sm:h-[75px] sm:w-48" />
            <Sk className="mb-1.5 h-5 w-14" />
          </div>
          <Sk className="mt-4 h-2 w-full max-w-[520px] rounded-full" />
        </div>
        <div className="grid grid-cols-3 gap-3 md:min-w-[330px]">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-btn border border-line px-3 py-3">
              <Sk className="h-2 w-12" />
              <Sk className="mt-2 h-6 w-14" />
            </div>
          ))}
        </div>
      </div>
      <SkTitle className="mb-3" />
      <SkTable rows={7} cols={6} />
    </SkeletonShell>
  );
}
