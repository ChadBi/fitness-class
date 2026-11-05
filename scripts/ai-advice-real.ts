/**
 * 用真实 DeepSeek 生成一份训练建议，检查端到端效果
 * 用法: npx tsx scripts/ai-advice-real.ts [学号]
 */
import fs from "node:fs";

// 先加载 .env，再动态导入（保证 aiConfig 能读到 key）
for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const { getOrCreateAdvice } = await import("../src/lib/ai/advice");

  const prisma = new PrismaClient();
  const studentNo = process.argv[2];

  const student = studentNo
    ? await prisma.student.findUnique({
        where: { studentNo },
        select: { id: true, name: true, studentNo: true, classId: true },
      })
    : await prisma.student.findFirst({
        where: { gender: "F", status: "ACTIVE" },
        orderBy: { studentNo: "asc" },
        select: { id: true, name: true, studentNo: true, classId: true },
      });

  if (!student) {
    console.error("找不到学生");
    process.exit(1);
  }

  const batch = await prisma.batch.findFirst({
    where: { classId: student.classId },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });
  if (!batch) {
    console.error("找不到批次");
    process.exit(1);
  }

  console.log(`学生：${student.name}（${student.studentNo}）`);
  console.log(`批次：${batch.name}`);
  console.log(`模型：${process.env.DEEPSEEK_MODEL}\n`);

  const t0 = Date.now();
  const res = await getOrCreateAdvice(student.id, batch.id, { force: true });
  const ms = Date.now() - t0;

  if (!res) {
    console.error("生成失败：没有可用的成绩");
    process.exit(1);
  }

  const c = res.content;
  console.log(`耗时：${ms} ms`);
  console.log(`来源：${c.source}`);
  if (res.fallbackReason) console.log(`降级原因：${res.fallbackReason}`);
  console.log("\n── 总评 ──");
  console.log(c.summary);
  console.log("\n── 薄弱项诊断 ──");
  for (const w of c.weaknesses) {
    console.log(`· [${w.name}] ${w.diagnosis}`);
    console.log(`  目标：${w.goal}`);
  }
  console.log("\n── 训练安排 ──");
  for (const p of c.plan) {
    console.log(`【${p.week}】${p.focus}`);
    for (const d of p.drills) console.log(`   - ${d.name}：${d.detail}（${d.freq}）`);
  }
  console.log("\n── 要点 ──");
  c.keyPoints.forEach((k) => console.log("· " + k));
  console.log("\n── 注意事项 ──");
  c.cautions.forEach((k) => console.log("· " + k));

  console.log("\n" + "=".repeat(48));
  const aiOk = c.source === "AI";
  console.log(aiOk ? `结论：AI 生成成功（${ms} ms）\n` : "结论：已降级为模板，请检查配置\n");
  await prisma.$disconnect();
  process.exit(aiOk ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
