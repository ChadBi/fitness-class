import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { assertTeacher, ForbiddenError } from "@/lib/auth/guards";
import { GRADE_LABEL } from "@/lib/standard";
import type { BreakdownRow } from "@/lib/items";

/**
 * 班级成绩导出（Excel）
 *
 * 供教师把成绩交给学校上报用。按「一人一行、一项一列」的宽表导出，
 * 原始成绩和算分结果都带上，方便对方核对。
 *
 * 权限：TEACHER 限该班任课教师；ADMIN 可跨班级导出；学生一律 403。
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ classId: string }> }
) {
  const { classId } = await params;

  // 统一走守卫：既校验角色和班级归属，也校验账号是否仍启用
  try {
    await assertTeacher(classId);
  } catch (e) {
    const status = e instanceof ForbiddenError ? 403 : 401;
    return new NextResponse("无权限", { status });
  }

  const batchId = req.nextUrl.searchParams.get("batch") ?? undefined;

  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { id: true, name: true, schoolYear: true },
  });
  if (!cls) return new NextResponse("班级不存在", { status: 404 });

  const batch = batchId
    ? await prisma.batch.findFirst({
        where: { id: batchId, classId },
        select: { id: true, name: true, testDate: true },
      })
    : await prisma.batch.findFirst({
        where: { classId },
        orderBy: { testDate: "desc" },
        select: { id: true, name: true, testDate: true },
      });
  if (!batch) return new NextResponse("该班还没有测试批次", { status: 404 });

  const students = await prisma.student.findMany({
    where: { classId },
    orderBy: { studentNo: "asc" },
    select: {
      studentNo: true,
      name: true,
      gender: true,
      grade: true,
      results: {
        where: { batchId: batch.id },
        select: {
          itemScores: true,
          standardScore: true,
          bonusScore: true,
          totalScore: true,
          grade: true,
        },
      },
    },
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "高校体测管理系统";
  const ws = wb.addWorksheet("成绩单", {
    views: [{ state: "frozen", ySplit: 3 }],
  });

  ws.mergeCells("A1:O1");
  ws.getCell("A1").value = `${cls.name} · ${batch.name} 成绩单`;
  ws.getCell("A1").font = { size: 14, bold: true };
  ws.getCell("A1").alignment = { horizontal: "center" };

  ws.mergeCells("A2:O2");
  ws.getCell("A2").value = `学年 ${cls.schoolYear} · 测试日期 ${batch.testDate
    .toISOString()
    .slice(0, 10)} · 导出时间 ${new Date().toLocaleString("zh-CN")} · 依据《国家学生体质健康标准（2014 年修订）》`;
  ws.getCell("A2").font = { size: 9, color: { argb: "FF666666" } };
  ws.getCell("A2").alignment = { horizontal: "center" };

  const header = [
    "学号", "姓名", "性别", "年级",
    "BMI", "肺活量(ml)", "50米(秒)", "坐位体前屈(cm)", "立定跳远(cm)",
    "力量项(次)", "耐力项(秒)",
    "标准分", "附加分", "总分", "等级",
  ];
  ws.getRow(3).values = header;
  ws.getRow(3).font = { bold: true, size: 10 };
  ws.getRow(3).alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(3).height = 22;
  ws.getRow(3).eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF3F9" } };
    cell.border = { bottom: { style: "thin", color: { argb: "FFBFCBDB" } } };
  });

  for (const s of students) {
    const r = s.results[0];
    const items = (r?.itemScores as unknown as BreakdownRow[] | null) ?? [];
    const get = (code: string) => items.find((i) => i.code === code)?.raw ?? null;
    const strength = s.gender === "M" ? get("pullUp") : get("sitUp60");
    const endurance = s.gender === "M" ? get("run1000") : get("run800");

    const row = ws.addRow([
      s.studentNo,
      s.name,
      s.gender === "M" ? "男" : "女",
      GRADE_LABEL[s.grade],
      get("bmi"),
      get("vitalCapacity"),
      get("sprint50"),
      get("sitAndReach"),
      get("standingLongJump"),
      strength,
      endurance,
      r?.standardScore ?? null,
      r?.bonusScore ?? null,
      r?.grade === "免测" ? "免测" : r?.totalScore ?? null,
      r?.grade ?? "未测",
    ]);
    row.alignment = { horizontal: "center" };
    row.font = { size: 10 };
    // 免测行标灰，避免被误当成绩统计
    if (r?.grade === "免测") {
      row.eachCell((c) => {
        c.font = { size: 10, color: { argb: "FF999999" } };
      });
    }
  }

  ws.columns = [
    { width: 14 }, { width: 10 }, { width: 6 }, { width: 8 },
    { width: 8 }, { width: 11 }, { width: 10 }, { width: 13 }, { width: 12 },
    { width: 11 }, { width: 11 },
    { width: 9 }, { width: 8 }, { width: 9 }, { width: 9 },
  ];

  const buf = await wb.xlsx.writeBuffer();
  const filename = encodeURIComponent(`${cls.name}-${batch.name}-成绩单.xlsx`);

  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
      "Cache-Control": "no-store",
    },
  });
}
