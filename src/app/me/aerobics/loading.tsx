import { SkeletonShell, Sk, SkTable } from "@/components/skeleton";
import { studentNav } from "@/lib/nav";

export default function Loading() {
  return (
    <SkeletonShell role="STUDENT" nav={studentNav}>
      <Sk className="mb-2 h-5 w-32" />
      <Sk className="mb-6 h-2.5 w-72" />
      <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="card px-4 py-3.5">
            <Sk className="h-3.5 w-32" />
            <Sk className="mt-2.5 h-2.5 w-full" />
            <Sk className="mt-1.5 h-2.5 w-2/3" />
          </div>
        ))}
      </div>
      <SkTable rows={4} cols={5} />
    </SkeletonShell>
  );
}
