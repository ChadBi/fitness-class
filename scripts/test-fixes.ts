/**
 * 自查修复的回归测试（建临时班级，跑完清理）
 * 运行：npx tsx scripts/test-fixes.ts
 *
 * 覆盖三处修复：
 *   1. 没有任何成绩的学生勾「免测」也能存下来（原来 updateMany 改不到行，静默丢失）
 *   2. 占位记录不参与评分，但仍能标记免测
 *   3. 成绩改动后，基于旧成绩生成的 AI 建议与班级简报缓存会失效
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { persistScores, EXEMPT_MARKER } from "../src/lib/save-scores";
import { splitRecords } from "../src/lib/items";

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

const TAG = "F" + Date.now().toString().slice(-6);

async function main() {
  console.log("\n自查修复回归测试\n");

  const teacher = await prisma.user.create({
    data: {
      loginName: `fix-${TAG}`,
      passwordHash: await bcrypt.hash("x", 4),
      role: "TEACHER",
      displayName: "测试教师",
      mustChangePassword: false,
    },
  });
  const cls = await prisma.classGroup.create({
    data: { name: `修复测试班-${TAG}`, schoolYear: "2026-2027", teacherId: teacher.id },
  });
  const batch = await prisma.batch.create({
    data: {
      classId: cls.id,
      schoolYear: "2026-2027",
      name: "测试批次",
      testDate: new Date(),
      status: "ACTIVE",
    },
  });
  const stu = await prisma.student.create({
    data: {
      classId: cls.id,
      studentNo: `${TAG}01`,
      name: "测试学生",
      gender: "M",
      grade: "JUNIOR",
    },
  });

  console.log(`临时班级：${cls.name}\n`);

  try {
    /* ── 1. 零成绩学生勾免测 ── */
    await persistScores({
      batchId: batch.id,
      classId: cls.id,
      updates: [],
      exemptChanges: [{ studentId: stu.id, isExempt: true }],
    });

    const marker = await prisma.scoreRecord.findFirst({
      where: { batchId: batch.id, studentId: stu.id, itemCode: EXEMPT_MARKER },
    });
    ok("无成绩也能存下免测标记", marker?.isExempt === true, String(marker?.isExempt));

    const br = await prisma.batchResult.findFirst({
      where: { batchId: batch.id, studentId: stu.id },
    });
    ok("批次结果等级为免测", br?.grade === "免测", String(br?.grade));

    /* ── 2. 取消免测 ── */
    await persistScores({
      batchId: batch.id,
      classId: cls.id,
      updates: [],
      exemptChanges: [{ studentId: stu.id, isExempt: false }],
    });
    const marker2 = await prisma.scoreRecord.findFirst({
      where: { batchId: batch.id, studentId: stu.id, itemCode: EXEMPT_MARKER },
    });
    ok("取消免测后标记为 false", marker2?.isExempt === false, String(marker2?.isExempt));

    /* ── 3. 占位记录不参与评分 ── */
    const split = splitRecords([
      { itemCode: EXEMPT_MARKER, rawValue: "", isExempt: true },
      { itemCode: "height", rawValue: "175", isExempt: false },
    ]);
    ok("占位记录不进评分项", Object.keys(split.items).length === 0, JSON.stringify(split.items));
    ok("占位记录仍能标记免测", split.isExempt === true);
    ok("身高照常解析", split.heightCm === 175, String(split.heightCm));

    /* ── 4. 成绩变更让 AI 缓存失效 ── */
    await prisma.aiArtifact.create({
      data: {
        type: "ADVICE",
        studentId: stu.id,
        batchId: batch.id,
        prompt: "p",
        content: { source: "AI" },
        model: "test",
        revision: 1,
      },
    });
    await prisma.aiArtifact.create({
      data: {
        type: "BRIEF",
        batchId: batch.id,
        prompt: "p",
        content: { headline: "x" },
        model: "test",
        revision: 1,
      },
    });
    const before = await prisma.aiArtifact.count({ where: { batchId: batch.id } });
    ok("AI 缓存已就位", before === 2, String(before));

    await persistScores({
      batchId: batch.id,
      classId: cls.id,
      updates: [{ studentId: stu.id, itemCode: "height", rawValue: "176" }],
      exemptChanges: [],
    });
    const after = await prisma.aiArtifact.count({ where: { batchId: batch.id } });
    ok("改成绩后建议与简报缓存都被清除", after === 0, String(after));
  } finally {
    /* ── 清理 ── */
    await prisma.aiArtifact.deleteMany({ where: { batchId: batch.id } });
    await prisma.batchResult.deleteMany({ where: { batchId: batch.id } });
    await prisma.scoreRecord.deleteMany({ where: { batchId: batch.id } });
    await prisma.batch.deleteMany({ where: { classId: cls.id } });
    await prisma.student.deleteMany({ where: { classId: cls.id } });
    await prisma.classGroup.delete({ where: { id: cls.id } });
    await prisma.user.delete({ where: { id: teacher.id } });
    console.log("\n临时数据已清理");
  }

  console.log("\n" + "=".repeat(50));
  console.log(fail === 0 ? `全部通过：${pass} 项\n` : `通过 ${pass}，失败 ${fail}\n`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
