/**
 * 录入保存链路集成测试（直连数据库，不走 HTTP）
 * 运行：npx tsx scripts/test-save.ts
 *
 * 验证：写单元格 → 重算 → 免测 → 清空删除 → 复原
 * 期望值全部从国标 JSON 里按「该生年级 + 性别」取，不写死数字
 */
import { PrismaClient } from "@prisma/client";
import { persistScores } from "../src/lib/save-scores";
import standard from "../data/standard/university-2014.json";

const prisma = new PrismaClient();
const STD = standard as any;

const GRADE_MAP: Record<string, string> = {
  FRESHMAN: "大一",
  SOPHOMORE: "大二",
  JUNIOR: "大三",
  SENIOR: "大四",
};

let pass = 0;
let fail = 0;
const eq = (name: string, actual: unknown, expect: unknown) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expect);
  if (ok) {
    pass++;
    console.log(`  ✓ ${name} → ${JSON.stringify(actual)}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} 期望 ${JSON.stringify(expect)}，实际 ${JSON.stringify(actual)}`);
  }
};
const near = (name: string, actual: number | null, expect: number, tol = 0.01) => {
  const ok = actual != null && Math.abs(actual - expect) <= tol;
  if (ok) {
    pass++;
    console.log(`  ✓ ${name} → ${actual?.toFixed(2)}`);
  } else {
    fail++;
    console.log(`  ✗ ${name} 期望 ≈${expect.toFixed(2)}，实际 ${actual}`);
  }
};

async function main() {
  console.log("\n录入保存链路集成测试\n");

  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: "2301" } },
    select: { id: true, name: true },
  });
  if (!cls) throw new Error("找不到测试班级，请先 npm run db:seed");

  const batch = await prisma.batch.findFirst({
    where: { classId: cls.id },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });
  if (!batch) throw new Error("找不到测试批次");

  const student = await prisma.student.findFirst({
    where: { classId: cls.id, gender: "M", status: "ACTIVE" },
    orderBy: { studentNo: "asc" },
    select: { id: true, name: true, gender: true, grade: true },
  });
  if (!student) throw new Error("找不到男生样本");

  const grp = STD.gradeMap[GRADE_MAP[student.grade]];
  console.log(
    `班级：${cls.name} / 批次：${batch.name}\n样本：${student.name}（${student.gender}，${GRADE_MAP[student.grade]} → ${grp}）\n`
  );

  const key = (code: string) => ({ batchId_studentId_itemCode: { batchId: batch.id, studentId: student.id, itemCode: code } });
  const readResult = () =>
    prisma.batchResult.findUnique({
      where: { batchId_studentId: { batchId: batch.id, studentId: student.id } },
    });
  const itemOf = async (code: string) =>
    ((await readResult())?.itemScores as any[] | undefined)?.find((x) => x.code === code);

  // 备份原始值
  const before = await readResult();
  const origTotal = before?.totalScore ?? 0;
  const origStandard = before?.standardScore ?? 0;
  const origVC = (await prisma.scoreRecord.findUnique({ where: key("vitalCapacity") }))?.rawValue ?? "";
  const origRun = (await prisma.scoreRecord.findUnique({ where: key("run1000") }))?.rawValue ?? "";
  const vcBefore = await itemOf("vitalCapacity");

  console.log(`初始：总分 ${origTotal.toFixed(2)}，肺活量 ${origVC}（单项 ${vcBefore?.score}）\n`);

  /* ── 1. 肺活量设为该年级的满分线 ── */
  const vcFull = STD.thresholds.vitalCapacity[student.gender][grp][0];
  console.log(`[1] 肺活量设为满分线 ${vcFull}（${student.gender}/${grp}）`);
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [{ studentId: student.id, itemCode: "vitalCapacity", rawValue: String(vcFull) }],
    exemptChanges: [],
  });
  let vc = await itemOf("vitalCapacity");
  eq("肺活量单项分", vc?.score, 100);
  eq("加权分 = 100 × 15%", vc?.weighted, 15);
  near(
    "标准分 = 原标准分 − 原加权 + 15",
    (await readResult())?.standardScore ?? null,
    origStandard - (vcBefore?.weighted ?? 0) + 15
  );

  /* ── 2. 低于最低档 → 0 分 ── */
  const vcMin = STD.thresholds.vitalCapacity[student.gender][grp][19];
  console.log(`\n[2] 肺活量设为 ${vcMin - 1}（低于最低档 ${vcMin}）`);
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [{ studentId: student.id, itemCode: "vitalCapacity", rawValue: String(vcMin - 1) }],
    exemptChanges: [],
  });
  vc = await itemOf("vitalCapacity");
  eq("单项分", vc?.score, 0);
  eq("加权分", vc?.weighted, 0);

  /* ── 3. 重复写入不产生多条 ── */
  console.log("\n[3] 同一项目连续写 3 次");
  for (const v of ["3000", "4000", "4300"]) {
    await persistScores({
      batchId: batch.id,
      classId: cls.id,
      updates: [{ studentId: student.id, itemCode: "vitalCapacity", rawValue: v }],
      exemptChanges: [],
    });
  }
  eq(
    "记录条数",
    await prisma.scoreRecord.count({
      where: { batchId: batch.id, studentId: student.id, itemCode: "vitalCapacity" },
    }),
    1
  );
  eq("取最后一次的值", (await prisma.scoreRecord.findUnique({ where: key("vitalCapacity") }))?.rawValue, "4300");

  /* ── 4. 时间格式等价 ── */
  console.log("\n[4] 1000 米：3'42\" 与 222 秒应等价");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [{ studentId: student.id, itemCode: "run1000", rawValue: "3'42\"" }],
    exemptChanges: [],
  });
  const runA = await itemOf("run1000");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [{ studentId: student.id, itemCode: "run1000", rawValue: "222" }],
    exemptChanges: [],
  });
  const runB = await itemOf("run1000");
  eq("两种写法得分相同", runA?.score, runB?.score);
  eq("解析为 222 秒", runB?.raw, 222);

  /* ── 5. 免测 ── */
  console.log("\n[5] 勾选免测");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [],
    exemptChanges: [{ studentId: student.id, isExempt: true }],
  });
  let r = await readResult();
  eq("等级", r?.grade, "免测");
  eq("总分置空", r?.totalScore, null);

  /* ── 6. 取消免测 ── */
  console.log("\n[6] 取消免测");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [],
    exemptChanges: [{ studentId: student.id, isExempt: false }],
  });
  r = await readResult();
  eq("等级恢复为评分等级", r?.grade !== "免测", true);

  /* ── 7. 清空 = 删除 ── */
  console.log("\n[7] 清空肺活量应删除记录");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [{ studentId: student.id, itemCode: "vitalCapacity", rawValue: "" }],
    exemptChanges: [],
  });
  eq(
    "记录已删除",
    await prisma.scoreRecord.count({
      where: { batchId: batch.id, studentId: student.id, itemCode: "vitalCapacity" },
    }),
    0
  );
  eq("明细标记为缺项", (await itemOf("vitalCapacity"))?.missing, true);

  /* ── 8. 复原（肺活量与 1000 米都还原） ── */
  console.log("\n[8] 复原原始数据");
  await persistScores({
    batchId: batch.id,
    classId: cls.id,
    updates: [
      { studentId: student.id, itemCode: "vitalCapacity", rawValue: origVC },
      { studentId: student.id, itemCode: "run1000", rawValue: origRun },
    ],
    exemptChanges: [{ studentId: student.id, isExempt: false }],
  });
  r = await readResult();
  near("总分恢复", r?.totalScore ?? null, origTotal);
  near("标准分恢复", r?.standardScore ?? null, origStandard);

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
