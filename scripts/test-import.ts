/**
 * Excel 导入链路测试（建临时班级，跑完清理）
 * 运行：npx tsx scripts/test-import.ts
 */
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";
import { doImportStudents, doImportScores } from "../src/lib/excel/import";
import { buildScoreTemplate, buildStudentTemplate } from "../src/lib/excel/template";
import { parseStudentSheet, parseScoreSheet } from "../src/lib/excel/parse";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}${extra ? " → " + extra : ""}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? " → " + extra : ""}`);
  }
};

/** 造一个 xlsx：headers + rows */
async function makeXlsx(headers: string[], rows: (string | number)[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

const TAG = "T" + Date.now().toString().slice(-6);

async function main() {
  console.log("\nExcel 导入链路测试\n");

  /* ── 准备临时班级 ── */
  const teacher = await prisma.user.create({
    data: {
      loginName: `test-${TAG}`,
      passwordHash: await bcrypt.hash("x", 4),
      role: "TEACHER",
      displayName: "测试教师",
      mustChangePassword: false,
    },
  });
  const cls = await prisma.classGroup.create({
    data: { name: `测试班-${TAG}`, schoolYear: "2026-2027", teacherId: teacher.id },
  });
  console.log(`临时班级：${cls.name}\n`);

  const noA = `${TAG}0001`;
  const noB = `${TAG}0002`;

  try {
    /* ── 1. 模板可回读 ── */
    console.log("[1] 生成的模板能被解析器读回");
    const tplS = await buildStudentTemplate("测试班");
    const p1 = await parseStudentSheet(tplS as unknown as ArrayBuffer);
    ok("学生模板有表头", p1.detected.includes("studentNo") && p1.detected.includes("name"));
    ok("学生模板示例行可解析", p1.rows.length === 2, `${p1.rows.length} 行`);

    /* ── 2. 导入学生（含一行非法性别） ── */
    console.log("\n[2] 导入学生名单：2 行合法 + 1 行性别非法");
    const studentFile = await makeXlsx(
      ["学号", "姓名", "性别", "年级"],
      [
        [noA, "测试男", "男", "大三"],
        [noB, "测试女", "女", "大三"],
        [`${TAG}0003`, "测试错", "未知", "大三"],
      ]
    );
    const r1 = await doImportStudents(cls.id, studentFile);
    ok("成功 2 行", r1.imported === 2, String(r1.imported));
    ok("报错 1 行", r1.errors.length === 1, r1.errors[0]?.message);
    ok("总行数 3", r1.total === 3, String(r1.total));

    /* ── 3. 账号与密码 ── */
    console.log("\n[3] 自动创建的账号与初始密码");
    const stuA = await prisma.student.findUnique({
      where: { studentNo: noA },
      include: { user: true },
    });
    ok("学生记录已建", !!stuA);
    ok("账号 = 学号", stuA?.user?.loginName === noA, stuA?.user?.loginName ?? "");
    ok("角色为 STUDENT", stuA?.user?.role === "STUDENT");
    ok("密码 = 学号后六位", await bcrypt.compare(noA.slice(-6), stuA!.user!.passwordHash));

    /* ── 4. 重复导入应跳过 ── */
    console.log("\n[4] 同一文件再导一次，应全部跳过");
    const r2 = await doImportStudents(cls.id, studentFile);
    ok("成功 0 行", r2.imported === 0);
    ok("跳过 2 行", r2.skipped === 2, String(r2.skipped));

    /* ── 5. 建批次并导入成绩 ── */
    console.log("\n[5] 导入成绩：男女项目混填，应各自忽略不属于自己的项目");
    const batch = await prisma.batch.create({
      data: {
        classId: cls.id,
        schoolYear: "2026-2027",
        name: "测试批次",
        testDate: new Date(),
        standardVersion: "2014",
      },
    });

    const scoreFile = await makeXlsx(
      [
        "学号",
        "姓名",
        "身高(cm)",
        "体重(kg)",
        "肺活量(ml)",
        "50米(s)",
        "坐位体前屈(cm)",
        "立定跳远(cm)",
        "引体向上(次)",
        "仰卧起坐(次)",
        "1000米",
        "800米",
      ],
      [
        // 男生：正常填引体 + 1000 米；同时故意在仰卧起坐列填 30（应被忽略）
        [noA, "测试男", 175, 68, 4300, 7.1, 17.7, 248, 15, 30, "3'42\"", ""],
        // 女生：正常填仰卧 + 800 米；故意在引体列填 8（应被忽略）
        [noB, "测试女", 162, 55, 3050, 8.2, 19.5, 182, 8, 47, "", "3'42\""],
        // 不在班里的学号
        [`${TAG}9999`, "查无此人", 170, 60, 3000, 8, 10, 200, 5, "", "4'00\"", ""],
      ]
    );

    const r3 = await doImportScores(cls.id, batch.id, scoreFile);
    ok("成功 2 行", r3.imported === 2, String(r3.imported));
    ok("学号不在名单中 → 报错", r3.errors.some((e) => e.message.includes("不在本班")), r3.errors[0]?.message);
    ok("给出性别忽略提示", r3.warnings.length >= 2, `${r3.warnings.length} 条`);

    /* ── 6. 写入结果 ── */
    console.log("\n[6] 落库与自动重算");
    const recA = await prisma.scoreRecord.findMany({
      where: { batchId: batch.id, studentId: stuA!.id },
      select: { itemCode: true },
    });
    const codesA = recA.map((r) => r.itemCode).sort();
    ok("男生没有 sitUp60", !codesA.includes("sitUp60"), codesA.join(","));
    ok("男生有 pullUp 与 run1000", codesA.includes("pullUp") && codesA.includes("run1000"));
    ok("男生共 8 条记录（含身高体重）", recA.length === 8, String(recA.length));

    const resA = await prisma.batchResult.findUnique({
      where: { batchId_studentId: { batchId: batch.id, studentId: stuA!.id } },
    });
    ok("已生成总分", resA?.totalScore != null, String(resA?.totalScore));
    ok("已判定等级", !!resA?.grade, resA?.grade ?? "");

    const stuB = await prisma.student.findUnique({ where: { studentNo: noB } });
    const recB = await prisma.scoreRecord.findMany({
      where: { batchId: batch.id, studentId: stuB!.id },
      select: { itemCode: true },
    });
    const codesB = recB.map((r) => r.itemCode).sort();
    ok("女生没有 pullUp", !codesB.includes("pullUp"), codesB.join(","));
    ok("女生有 sitUp60 与 run800", codesB.includes("sitUp60") && codesB.includes("run800"));

    /* ── 7. 时间格式 ── */
    console.log("\n[7] 时间格式");
    const run = await prisma.scoreRecord.findFirst({
      where: { batchId: batch.id, studentId: stuA!.id, itemCode: "run1000" },
      select: { rawValue: true },
    });
    ok("原样保留 3'42\"", run?.rawValue === "3'42\"", run?.rawValue ?? "");
    const item = (resA?.itemScores as any[])?.find((x) => x.code === "run1000");
    ok("引擎解析为 222 秒", item?.raw === 222, String(item?.raw));

    /* ── 8. 覆盖语义 ── */
    console.log("\n[8] 重复导入成绩应覆盖而非累加");
    const before = await prisma.scoreRecord.count({ where: { batchId: batch.id } });
    await doImportScores(cls.id, batch.id, scoreFile);
    const after = await prisma.scoreRecord.count({ where: { batchId: batch.id } });
    ok("记录数不变", before === after, `${before} → ${after}`);

    /* ── 9. 成绩模板可回读 ── */
    console.log("\n[9] 成绩模板能被解析器读回");
    const tplC = await buildScoreTemplate("测试班", "测试批次", [
      { studentNo: noA, name: "测试男", gender: "M" },
      { studentNo: noB, name: "测试女", gender: "F" },
    ]);
    const p2 = await parseScoreSheet(tplC as unknown as ArrayBuffer);
    ok("识别到成绩列", p2.detected.includes("vitalCapacity") && p2.detected.includes("run1000"));
    ok("示例行可解析", p2.rows.length === 2, `${p2.rows.length} 行`);
  } finally {
    console.log("\n清理临时数据…");
    await prisma.classGroup.delete({ where: { id: cls.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: teacher.id } }).catch(() => {});
  }

  console.log("\n" + "=".repeat(50));
  console.log(fail === 0 ? `全部通过：${pass} 项\n` : `通过 ${pass}，失败 ${fail}\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
