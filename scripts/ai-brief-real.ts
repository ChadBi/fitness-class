/**
 * 用真实 DeepSeek 生成班级简报并打印
 * 用法: npx tsx scripts/ai-brief-real.ts [班级名关键字]
 */
import fs from "node:fs";

for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const { generateClassBrief } = await import("../src/lib/ai/brief");
  const prisma = new PrismaClient();

  const keyword = process.argv[2] ?? "2301";
  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: keyword } },
    select: { id: true, name: true },
  });
  if (!cls) {
    console.error("找不到班级");
    process.exit(1);
  }
  const batch = await prisma.batch.findFirst({
    where: { classId: cls.id },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });
  if (!batch) {
    console.error("找不到批次");
    process.exit(1);
  }

  console.log(`班级：${cls.name}`);
  console.log(`批次：${batch.name}`);
  console.log(`模型：${process.env.DEEPSEEK_MODEL}\n`);

  const t0 = Date.now();
  const res = await generateClassBrief(cls.id, batch.id);
  const ms = Date.now() - t0;

  if (!res) {
    console.error("生成失败");
    process.exit(1);
  }
  const c = res.content;
  console.log(`耗时：${ms} ms`);
  console.log(`来源：${c.source}`);
  if (res.fallbackReason) console.log(`降级原因：${res.fallbackReason}`);
  console.log("\n── 标题 ──");
  console.log(c.headline);
  console.log(`\n── 正文（${c.body.length} 字）──`);
  console.log(c.body);
  if (c.highlights.length) {
    console.log("\n── 值得肯定 ──");
    c.highlights.forEach((h) => console.log("· " + h));
  }
  if (c.actions.length) {
    console.log("\n── 下一步建议 ──");
    c.actions.forEach((a) => console.log("· " + a));
  }

  console.log("\n" + "=".repeat(48));
  console.log(c.source === "AI" ? `结论：AI 生成成功（${ms} ms）\n` : "结论：已降级为模板\n");
  await prisma.$disconnect();
  process.exit(c.source === "AI" ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
