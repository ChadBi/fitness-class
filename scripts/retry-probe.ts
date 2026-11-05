/**
 * 端到端格式稳定性压测（走真实 chatJSON，含自动重试）
 * 用法: npx tsx scripts/retry-probe.ts [次数] [advice|brief]
 *
 * 关注三个数：
 *   - 首次就成功的比例（越接近 100% 越好，说明提示词够硬）
 *   - 触发重试的比例（格式失败但被救回）
 *   - 最终失败的比例（会降级为模板）
 */
import fs from "node:fs";

for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const N = Number(process.argv[2] ?? 10);
const WHICH = (process.argv[3] ?? "advice") as "advice" | "brief";

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const { chatJSON, aiStats, AI_MODEL } = await import("../src/lib/ai/client");
  const { buildFacts, SYSTEM_PROMPT, buildUserPrompt } = await import("../src/lib/ai/advice");
  const { buildClassFacts, BRIEF_SYSTEM, buildBriefPrompt } = await import("../src/lib/ai/brief");

  const prisma = new PrismaClient();

  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: "2301" } },
    select: { id: true },
  });
  const batch = await prisma.batch.findFirst({
    where: { classId: cls!.id },
    orderBy: { testDate: "desc" },
    select: { id: true },
  });

  let system: string;
  let user: string;
  if (WHICH === "advice") {
    const student = await prisma.student.findFirst({
      where: { classId: cls!.id, gender: "F" },
      orderBy: { studentNo: "asc" },
      select: { id: true },
    });
    const facts = await buildFacts(student!.id, batch!.id);
    system = SYSTEM_PROMPT;
    user = buildUserPrompt(facts!);
  } else {
    const facts = await buildClassFacts(cls!.id, batch!.id);
    system = BRIEF_SYSTEM;
    user = buildBriefPrompt(facts!);
  }

  console.log(`\n模型：${AI_MODEL}   场景：${WHICH}   次数：${N}\n`);

  aiStats.reset();
  let ok = 0;
  const latencies: number[] = [];

  for (let i = 1; i <= N; i++) {
    const t0 = Date.now();
    try {
      await chatJSON({ system, user });
      ok++;
      const ms = Date.now() - t0;
      latencies.push(ms);
      console.log(`  ${String(i).padStart(2)}. ✓ ${String(ms).padStart(6)}ms`);
    } catch (e) {
      console.log(`  ${String(i).padStart(2)}. ✗ ${e instanceof Error ? e.message.slice(0, 80) : "失败"}`);
    }
  }

  const avg = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
  const max = latencies.length ? Math.max(...latencies) : 0;

  console.log("\n" + "=".repeat(60));
  console.log(`总请求（含重试）：${aiStats.calls}`);
  console.log(`成功：${ok} / ${N}   最终失败：${N - ok}`);
  console.log(`其中因格式问题触发重试：${aiStats.retries} 次`);
  console.log(
    `首次成功率：${(((N - aiStats.retries - (N - ok)) / N) * 100).toFixed(1)}%` +
      `   重试救回：${aiStats.retries - aiStats.failures} 次` +
      `   最终失败率：${(((N - ok) / N) * 100).toFixed(1)}%`
  );
  console.log(`平均延迟 ${avg}ms（最大 ${max}ms）`);
  console.log("");

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
