import { SkeletonShell, Sk } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav} subtitle="AI 智能助手">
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
