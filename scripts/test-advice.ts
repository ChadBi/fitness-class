/**
 * AI 建议链路测试（不调用真实 DeepSeek，用 mock fetch）
 * 运行：npx tsx scripts/test-advice.ts
 *
 * 验证：事实采集 → AI 调用 → 结构校验 → 性别/项目护栏 → 降级 → 缓存
 */
import { PrismaClient } from "@prisma/client";
import { buildFacts, getOrCreateAdvice } from "../src/lib/ai/advice";
import { buildTemplateAdvice } from "../src/lib/ai/templates";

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

/** 伪造 DeepSeek 响应 */
function mockFetch(content: string | (() => never)) {
  globalThis.fetch = (async () => {
    if (typeof content === "function") content();
    return new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;
}

const validAdvice = (itemCode: string) =>
  JSON.stringify({
    summary: "总体良好，需加强薄弱项。",
    weaknesses: [
      { item: itemCode, diagnosis: "该项得分偏低，基础能力不足。", goal: "12 周内提升到 80 分。" },
    ],
    plan: [
      {
        week: "第 1-4 周",
        focus: "建立规律",
        drills: [{ name: "有氧慢跑", detail: "25 分钟", freq: "每周 3 次" }],
      },
    ],
    keyPoints: ["保持每周三次"],
    cautions: ["如有不适立即停止并就医"],
  });

async function main() {
  console.log("\nAI 建议链路测试\n");

  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: "2301" } },
    select: { id: true },
  });
  const batch = await prisma.batch.findFirst({
    where: { classId: cls!.id },
    orderBy: { testDate: "desc" },
    select: { id: true },
  });

  // 找一个女生（项目集合与男生不同，用于验证护栏）
  const female = await prisma.student.findFirst({
    where: { classId: cls!.id, gender: "F" },
    orderBy: { studentNo: "asc" },
    select: { id: true, name: true },
  });
  if (!batch || !female) throw new Error("缺少测试数据，请先 npm run db:seed");

  /* ── 1. 事实采集 ── */
  console.log("[1] 事实采集（女生）");
  const facts = await buildFacts(female.id, batch.id);
  ok("返回事实", !!facts);
  // items 不含 BMI（BMI 单独放在 bmi 字段），女生 6 项
  ok("评分项目数为 6", facts?.items.length === 6, String(facts?.items.length));
  ok("BMI 单独提供", facts?.bmi.band != null && facts?.bmi.band !== "");
  ok(
    "不含引体向上 / 1000 米",
    !facts?.items.some((i) => i.code === "pullUp" || i.code === "run1000")
  );
  ok(
    "含仰卧起坐 / 800 米",
    !!facts?.items.some((i) => i.code === "sitUp60") && !!facts?.items.some((i) => i.code === "run800")
  );
  const weakCodes = facts!.weak.map((w) => w.code);
  console.log(`     薄弱项：${weakCodes.join(", ") || "无"}`);

  /* ── 2. 静态模板 ── */
  console.log("\n[2] 静态模板");
  const tpl = buildTemplateAdvice(facts!);
  ok("来源标记", tpl.source === "TEMPLATE");
  ok("有总评", tpl.summary.length > 0);
  ok("有计划", tpl.plan.length > 0, `${tpl.plan.length} 个阶段`);
  ok("有注意事项", tpl.cautions.length > 0);
  ok(
    "模板不出现男生的项目名",
    !tpl.weaknesses.some((w) => w.item === "pullUp" || w.item === "run1000")
  );

  /* ── 3. 合法 AI 响应 ── */
  console.log("\n[3] 合法 AI 响应应被采纳");
  process.env.DEEPSEEK_API_KEY = "sk-test-not-real";
  await prisma.aiArtifact.deleteMany({ where: { studentId: female.id } });
  mockFetch(validAdvice(weakCodes[0] ?? "sitUp60"));
  const r1 = await getOrCreateAdvice(female.id, batch.id);
  ok("来源为 AI", r1?.content.source === "AI", r1?.content.source);
  ok("无降级原因", !r1?.fallbackReason);
  ok("首次非缓存", r1?.fromCache === false);

  /* ── 4. 缓存 ── */
  console.log("\n[4] 第二次读取应命中缓存");
  const r2 = await getOrCreateAdvice(female.id, batch.id);
  ok("命中缓存", r2?.fromCache === true);

  /* ── 5. 编造项目 → 降级 ── */
  console.log("\n[5] 模型返回女生没有的「引体向上」→ 应被拦截并降级");
  mockFetch(validAdvice("pullUp"));
  const r3 = await getOrCreateAdvice(female.id, batch.id, { force: true });
  ok("降级为模板", r3?.content.source === "TEMPLATE", r3?.content.source);
  ok("给出降级原因", !!r3?.fallbackReason, r3?.fallbackReason?.slice(0, 40));

  /* ── 6. 非法 JSON → 降级 ── */
  console.log("\n[6] 模型返回非 JSON → 应降级");
  mockFetch("这不是 JSON");
  const r4 = await getOrCreateAdvice(female.id, batch.id, { force: true });
  ok("降级为模板", r4?.content.source === "TEMPLATE");

  /* ── 7. 网络异常 → 降级 ── */
  console.log("\n[7] 网络异常 → 应降级且不抛错");
  globalThis.fetch = (async () => {
    throw new Error("ECONNRESET");
  }) as typeof fetch;
  const r5 = await getOrCreateAdvice(female.id, batch.id, { force: true });
  ok("降级为模板", r5?.content.source === "TEMPLATE");
  ok("页面不会崩（返回了内容）", !!r5?.content.summary);

  /* ── 8. 无 Key → 直接模板 ── */
  console.log("\n[8] 未配置 Key → 直接使用模板");
  delete process.env.DEEPSEEK_API_KEY;
  const r6 = await getOrCreateAdvice(female.id, batch.id, { force: true });
  ok("降级为模板", r6?.content.source === "TEMPLATE");
  ok("原因说明未配置", r6?.fallbackReason?.includes("DEEPSEEK_API_KEY") === true, r6?.fallbackReason);

  /* ── 9. 结构完整性 ── */
  console.log("\n[9] 最终内容结构完整");
  const c = r6!.content;
  ok("summary", typeof c.summary === "string" && c.summary.length > 0);
  ok("plan 每阶段都有训练项", c.plan.every((p) => p.drills.length > 0));
  ok("每个训练项都有频次", c.plan.every((p) => p.drills.every((d) => d.freq.length > 0)));
  ok("cautions 含就医提示", c.cautions.some((x) => x.includes("就医") || x.includes("不适")));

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
