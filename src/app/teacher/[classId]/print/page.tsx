import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { GRADE_LABEL, STANDARD } from "@/lib/standard";
import { PrintButton } from "@/components/print-button";
import type { BreakdownRow } from "@/lib/items";

/**
 * 班级成绩单（打印专用）
 *
 * 和导出 Excel 的区别：这份是给老师打印张贴/存档用的，
 * 排版按 A4 横向压缩，一页尽量放完一个班；没有导航和交互。
 */
export default async function PrintRosterPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ batch?: string }>;
}) {
  const { classId } = await params;
  const sp = await searchParams;
  const session = await requireTeacherPage();

  const cls = await prisma.classGroup.findFirst({
    where: {
      id: classId,
      ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
    },
    select: { name: true, schoolYear: true },
  });
  if (!cls) notFound();

  const batches = await prisma.batch.findMany({
    where: { classId },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true, testDate: true },
  });
  const batchId =
    sp.batch && batches.some((b) => b.id === sp.batch) ? sp.batch : batches[0]?.id;
  if (!batchId) notFound();
  const batch = batches.find((b) => b.id === batchId)!;

  const students = await prisma.student.findMany({
    where: { classId },
    orderBy: { studentNo: "asc" },
    select: {
      studentNo: true,
      name: true,
      gender: true,
      grade: true,
      results: {
        where: { batchId },
        select: { itemScores: true, totalScore: true, grade: true },
      },
    },
  });

  // 表头按班级里第一个学生的性别决定用哪套项目名（同班同性别混排时用中性名）
  const sample = (students[0]?.results[0]?.itemScores as unknown as BreakdownRow[] | null) ?? [];
  const columns = sample.length > 0
    ? sample.map((r) => ({ code: r.code, name: r.name }))
    : Object.entries(STANDARD.items).map(([code, meta]) => ({ code, name: meta.name }));

  const scored = students.filter((s) => s.results[0]?.grade !== "免测");
  const avg =
    scored.length > 0
      ? scored.reduce((a, s) => a + (s.results[0]?.totalScore ?? 0), 0) / scored.length
      : null;

  return (
    <div className="mx-auto max-w-[1100px] px-6 py-6 print:px-0 print:py-0">
      {/* 屏幕上的工具条，打印时隐藏 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-sub">
          <Link href={`/teacher/${classId}`} className="hover:text-ink">
            返回班级总览
          </Link>
          <span className="text-line-strong">/</span>
          {batches.map((b) => (
            <Link
              key={b.id}
              href={`/teacher/${classId}/print?batch=${b.id}`}
              aria-current={b.id === batchId ? "page" : undefined}
              className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors ${
                b.id === batchId
                  ? "border-brand-line bg-brand-soft text-brand"
                  : "border-line bg-card text-sub hover:border-line-strong hover:text-ink"
              }`}
            >
              {b.name}
            </Link>
          ))}
        </div>
        <PrintButton label="打印成绩单" />
      </div>

      {/* 表头 */}
      <div className="mb-3 border-b border-line pb-2 print:mb-2">
        <h1 className="display text-[18px] text-ink">{cls.name} · 成绩单</h1>
        <p className="mt-0.5 text-[11px] text-sub">
          {batch.name} · 测试日期 {batch.testDate.toISOString().slice(0, 10)} · 学年{" "}
          {cls.schoolYear} · 实测 {scored.length} 人
          {avg != null && ` · 班级均分 ${avg.toFixed(1)}`}
          · 依据《国家学生体质健康标准（2014 年修订）》
        </p>
      </div>

      <table className="w-full border-collapse text-[10.5px]">
        <thead>
          <tr className="border-b border-line-strong">
            <th className="px-1.5 py-1 text-left font-bold text-ink">学号</th>
            <th className="px-1.5 py-1 text-left font-bold text-ink">姓名</th>
            <th className="px-1 py-1 font-bold text-ink">性别</th>
            {columns.map((c) => (
              <th key={c.code} className="px-1 py-1 text-right font-bold text-ink">
                {c.name}
              </th>
            ))}
            <th className="px-1.5 py-1 text-right font-bold text-ink">总分</th>
            <th className="px-1.5 py-1 text-center font-bold text-ink">等级</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s) => {
            const r = s.results[0];
            const items = (r?.itemScores as unknown as BreakdownRow[] | null) ?? [];
            const map = new Map(items.map((i) => [i.code, i]));
            const exempt = r?.grade === "免测";
            return (
              <tr key={s.studentNo} className="border-b border-line">
                <td className="tabular px-1.5 py-[3px] text-body">{s.studentNo}</td>
                <td className="px-1.5 py-[3px] font-semibold text-ink">{s.name}</td>
                <td className="px-1 py-[3px] text-center text-sub">
                  {s.gender === "M" ? "男" : "女"}
                </td>
                {columns.map((c) => {
                  const v = map.get(c.code);
                  return (
                    <td key={c.code} className="tabular px-1 py-[3px] text-right text-body">
                      {v?.raw == null ? "—" : v.raw}
                    </td>
                  );
                })}
                <td className="tabular px-1.5 py-[3px] text-right font-bold text-ink">
                  {exempt ? "免测" : r?.totalScore != null ? r.totalScore.toFixed(1) : "—"}
                </td>
                <td className="px-1.5 py-[3px] text-center text-body">{r?.grade ?? "未测"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="mt-3 text-[9.5px] text-sub print:mt-2">
        说明：表格中各项为原始成绩（时间类单位为秒）。总分 = 标准分 + 附加分，上限 120。
        免测学生不计入班级均分。
      </p>
    </div>
  );
}
