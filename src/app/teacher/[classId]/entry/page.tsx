import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { EntryTable, type RowStudent, type RowState } from "./entry-table";
import { createBatch } from "./actions";


export default async function EntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ batch?: string }>;
}) {
  const { classId } = await params;
  const { batch: batchParam } = await searchParams;
  const session = await requireTeacherPage(classId);

  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { id: true, name: true, schoolYear: true },
  });
  if (!cls) notFound();

  const batches = await prisma.batch.findMany({
    where: { classId, status: { not: "ARCHIVED" } },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true, testDate: true },
  });

  const students = await prisma.student.findMany({
    where: { classId, status: "ACTIVE" },
    orderBy: { studentNo: "asc" },
    select: { id: true, studentNo: true, name: true, gender: true, grade: true },
  });

  // 没批次时给一个新建入口，否则无法录分
  if (batches.length === 0) {
    const now = new Date();
    const y = now.getFullYear();
    const defaultName = `${y} 年秋季体测`;
    return (
      <AppShell role="TEACHER" userName={session.name} subtitle={cls.name} nav={teacherNav(classId)}>
        <div className="card mx-auto max-w-md p-6">
          <h2 className="text-[15px] font-bold text-ink">先创建一个测试批次</h2>
          <p className="mt-1 text-[12px] text-sub">
            一个批次 = 一次体测。成绩按批次存放，方便看趋势。
          </p>
          <form action={createBatch} className="mt-4 space-y-3">
            <input type="hidden" name="classId" value={classId} />
            <div>
              <label className="label" htmlFor="name">
                批次名称
              </label>
              <input id="name" name="name" className="input" defaultValue={defaultName} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="schoolYear">
                  学年
                </label>
                <input
                  id="schoolYear"
                  name="schoolYear"
                  className="input"
                  defaultValue={`${y}-${y + 1}`}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="testDate">
                  测试日期
                </label>
                <input
                  id="testDate"
                  name="testDate"
                  type="date"
                  className="input"
                  defaultValue={now.toISOString().slice(0, 10)}
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn-primary w-full">
              创建并开始录入
            </button>
          </form>
        </div>
      </AppShell>
    );
  }

  const batch = batches.find((b) => b.id === batchParam) ?? batches[0];

  const records = await prisma.scoreRecord.findMany({
    where: { batchId: batch.id },
    select: { studentId: true, itemCode: true, rawValue: true, isExempt: true },
  });

  const initial: Record<string, RowState> = {};
  for (const s of students) initial[s.id] = { values: {}, isExempt: false };
  for (const r of records) {
    const row = initial[r.studentId];
    if (!row) continue;
    row.values[r.itemCode] = r.rawValue;
    if (r.isExempt) row.isExempt = true;
  }

  const rowStudents: RowStudent[] = students.map((s) => ({
    id: s.id,
    studentNo: s.studentNo,
    name: s.name,
    gender: s.gender,
    grade: s.grade,
  }));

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
        <span className="font-semibold text-ink">成绩录入</span>
      </div>

      {/*
        key 必须带 batch.id：切换批次时 URL 只变 query，组件实例会被复用，
        而 rows 是用 useState 从 initial 初始化的，只在挂载时跑一次。
        没有 key 的话表格会一直显示上一个批次的数据（下拉框变了、表格没变），
        更危险的是此时编辑会把旧值写进新批次。
      */}
      <EntryTable
        key={batch.id}
        classId={classId}
        className={cls.name}
        batchId={batch.id}
        batchName={batch.name}
        batches={batches.map((b) => ({ id: b.id, name: b.name }))}
        students={rowStudents}
        initial={initial}
      />
    </AppShell>
  );
}
