import { SkeletonShell, Sk } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav}>
      <Sk className="mb-4 h-2.5 w-40" />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Sk className="aspect-video w-full rounded-card" />
        <div className="space-y-2">
          <Sk className="aspect-video w-full rounded-card" />
          <Sk className="h-20 w-full rounded-card" />
        </div>
      </div>
    </SkeletonShell>
  );
}
