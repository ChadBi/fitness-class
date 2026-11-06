import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { ImportPanel } from "./import-panel";

export default async function ImportPage({
  params,
}: {
  params: Promise<{ classId: string }>;
}) {
  const { classId } = await params;
  const session = await requireTeacherPage(classId);

  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { id: true, name: true, schoolYear: true },
  });
  if (!cls) notFound();

  const [batches, studentCount] = await Promise.all([
    prisma.batch.findMany({
      where: { classId, status: { not: "ARCHIVED" } },
      orderBy: { testDate: "desc" },
      select: { id: true, name: true },
    }),
    prisma.student.count({ where: { classId, status: "ACTIVE" } }),
  ]);

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle={`${cls.name} · ${cls.schoolYear} 学年`}
      nav={teacherNav(classId)}
    >
      <div className="mb-4 flex items-center gap-2 text-[12px] text-sub">
        <Link href="/teacher" className="hover:text-ink">
          我的班级
        </Link>
        <span className="text-line-strong">/</span>
        <Link href={`/teacher/${classId}`} className="hover:text-ink">
          {cls.name}
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">历史导入</span>
      </div>

      <ImportPanel
        classId={classId}
        className={cls.name}
        batches={batches}
        studentCount={studentCount}
      />
    </AppShell>
  );
}
