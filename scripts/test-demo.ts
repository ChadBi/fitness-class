/**
 * 演示数据生成/清空测试
 * 运行：npx tsx scripts/test-demo.ts
 *
 * 重点验证：清空只删演示数据，真实数据分毫不动
 */
import { PrismaClient } from "@prisma/client";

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

async function main() {
  const { generateDemoData, clearDemoData, demoStats, DEMO_TEACHER_PHONE } = await import(
    "../src/lib/demo"
  );

  console.log("\n演示数据生成/清空测试\n");

  // 先清干净，保证起点一致
  await clearDemoData();

  // 记录真实数据基线
  const realBefore = {
    classes: await prisma.classGroup.count({ where: { isDemo: false } }),
    students: await prisma.student.count(),
    batches: await prisma.batch.count(),
    scores: await prisma.scoreRecord.count(),
    users: await prisma.user.count({ where: { role: { not: "ADMIN" } } }),
  };
  console.log(
    `真实数据基线：${realBefore.classes} 班 / ${realBefore.students} 学生 / ${realBefore.batches} 批次 / ${realBefore.scores} 成绩\n`
  );

  /* ── 1. 生成 ── */
  console.log("[1] 生成演示数据（1 班 × 10 人 × 2 批次）");
  const t0 = Date.now();
  const r = await generateDemoData({ classCount: 1, studentsPerClass: 10, batchCount: 2 });
  const ms = Date.now() - t0;
  ok("返回班级数", r.classes === 1, String(r.classes));
  ok("返回学生数", r.students === 10, String(r.students));
  ok("返回批次数", r.batches === 2, String(r.batches));
  console.log(`     耗时 ${ms}ms，写入 ${r.scores} 条成绩`);

  /* ── 2. 数据正确性 ── */
  console.log("\n[2] 生成的数据是否可用");
  const stats = await demoStats();
  ok("演示班级数", stats.classCount === 1, String(stats.classCount));
  ok("演示学生数", stats.studentCount === 10, String(stats.studentCount));
  ok("演示批次数", stats.batchCount === 2, String(stats.batchCount));

  const demoClass = await prisma.classGroup.findFirst({
    where: { isDemo: true },
    select: { id: true, teacher: { select: { loginName: true } } },
  });
  ok("班级挂在演示教师下", demoClass?.teacher.loginName === DEMO_TEACHER_PHONE);

  const students = await prisma.student.findMany({
    where: { classId: demoClass!.id },
    select: { id: true, studentNo: true, gender: true, user: { select: { loginName: true, role: true } } },
  });
  ok("学生都有账号", students.every((s) => !!s.user));
  ok("账号即学号", students.every((s) => s.user!.loginName === s.studentNo));
  ok("演示学号以 99 开头", students.every((s) => s.studentNo.startsWith("99")));

  const results = await prisma.batchResult.findMany({
    where: { student: { classId: demoClass!.id } },
    select: { totalScore: true, grade: true, studentId: true },
  });
  ok("每生每批次都有结果", results.length === 20, String(results.length));
  ok("已算出总分", results.filter((x) => x.totalScore != null).length > 0);

  // 免测：每班第 2 人
  const exempt = results.filter((x) => x.grade === "免测");
  ok("每批次各有 1 人免测", exempt.length === 2, String(exempt.length));

  // 男女项目不同
  const female = students.find((s) => s.gender === "F");
  if (female) {
    const codes = await prisma.scoreRecord.findMany({
      where: { studentId: female.id },
      select: { itemCode: true },
    });
    const set = new Set(codes.map((c) => c.itemCode));
    ok("女生无 pullUp", !set.has("pullUp"));
    ok("女生有 sitUp60 与 run800", set.has("sitUp60") && set.has("run800"));
  }

  /* ── 3. 重复生成会累加（不清空则再生成一批） ── */
  console.log("\n[3] 再次生成应新增而不是覆盖");
  await generateDemoData({ classCount: 1, studentsPerClass: 5, batchCount: 1 });
  const stats2 = await demoStats();
  ok("演示班级变为 2 个", stats2.classCount === 2, String(stats2.classCount));
  ok("演示学生累加", stats2.studentCount === 15, String(stats2.studentCount));

  /* ── 4. 清空只删演示数据 ── */
  console.log("\n[4] 清空演示数据");
  const cleared = await clearDemoData();
  ok("报告删除班级数", cleared.classes === 2, String(cleared.classes));
  ok("报告删除学生数", cleared.students === 15, String(cleared.students));

  const stats3 = await demoStats();
  ok("演示班级已清空", stats3.classCount === 0);

  const realAfter = {
    classes: await prisma.classGroup.count({ where: { isDemo: false } }),
    students: await prisma.student.count(),
    batches: await prisma.batch.count(),
    scores: await prisma.scoreRecord.count(),
    users: await prisma.user.count({ where: { role: { not: "ADMIN" } } }),
  };
  ok("真实班级数不变", realAfter.classes === realBefore.classes, `${realBefore.classes} → ${realAfter.classes}`);
  ok("真实学生数不变", realAfter.students === realBefore.students, `${realBefore.students} → ${realAfter.students}`);
  ok("真实批次数不变", realAfter.batches === realBefore.batches, `${realBefore.batches} → ${realAfter.batches}`);
  ok("真实成绩数不变", realAfter.scores === realBefore.scores, `${realBefore.scores} → ${realAfter.scores}`);
  ok("用户数回到基线", realAfter.users === realBefore.users, `${realBefore.users} → ${realAfter.users}`);

  const demoTeacher = await prisma.user.findUnique({
    where: { loginName: DEMO_TEACHER_PHONE },
    select: { id: true },
  });
  ok("无班级时演示教师也被清掉", demoTeacher === null);

  console.log("\n" + "=".repeat(50));
  console.log(fail === 0 ? `全部通过：${pass} 项\n` : `通过 ${pass}，失败 ${fail}\n`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
