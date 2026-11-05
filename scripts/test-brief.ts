/**
 * 班级简报链路测试（mock，不消耗真实额度）
 * 运行：npx tsx scripts/test-brief.ts
 */
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";

// 加载 .env 后再动态导入
for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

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

function mockFetch(content: string) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const { buildClassFacts, buildTemplateBrief, generateClassBrief, findClassBrief } = await import(
    "../src/lib/ai/brief"
  );
  const prisma = new PrismaClient();

  console.log("\n班级简报链路测试\n");

  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: "2301" } },
    select: { id: true, name: true },
  });
  const batch = await prisma.batch.findFirst({
    where: { classId: cls!.id },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true },
  });
  if (!cls || !batch) throw new Error("缺少测试数据");

  // 备份已有简报，测试结束原样还原，避免污染演示数据
  const backup = await prisma.aiArtifact.findFirst({
    where: { type: "BRIEF", batchId: batch.id, studentId: null },
  });

  /* ── 1. 事实采集 ── */
  console.log("[1] 班级事实采集");
  const facts = await buildClassFacts(cls.id, batch.id);
  ok("返回事实", !!facts);
  ok("有实测人数", (facts?.tested ?? 0) > 0, String(facts?.tested));
  ok("有均分", facts?.avg != null, facts?.avg?.toFixed(1));
  ok("有等级分布", (facts?.dist["优秀"] ?? 0) + (facts?.dist["良好"] ?? 0) > 0);
  ok("有薄弱项", (facts?.weak.length ?? 0) > 0, `${facts?.weak.length} 项`);
  ok("男女均分分开算", facts?.maleAvg != null && facts?.femaleAvg != null,
    `${facts?.maleAvg?.toFixed(1)} / ${facts?.femaleAvg?.toFixed(1)}`);
  ok("弱点带性别标注", facts?.weak.every((w) => w.gender === "男生" || w.gender === "女生") === true);

  /* ── 2. 模板简报 ── */
  console.log("\n[2] 系统模板简报");
  const tpl = buildTemplateBrief(facts!);
  ok("来源标记", tpl.source === "TEMPLATE");
  ok("有标题", tpl.headline.length > 0, tpl.headline);
  ok("正文长度合理", tpl.body.length >= 60 && tpl.body.length <= 800, `${tpl.body.length} 字`);
  ok("有下一步建议", tpl.actions.length > 0, `${tpl.actions.length} 条`);
  ok("正文含均分数字", facts?.avg != null ? tpl.body.includes(facts.avg.toFixed(1)) : true);

  /* ── 3. 合法 AI 输出 ── */
  console.log("\n[3] 合法 AI 输出应被采纳");
  process.env.DEEPSEEK_API_KEY = "sk-test-not-real";
  await prisma.aiArtifact.deleteMany({ where: { type: "BRIEF", batchId: batch.id } });

  mockFetch(
    JSON.stringify({
      headline: "班级整体达良好水平，耐力跑是主要短板",
      body:
        "本批次全班实测人数与应测人数基本一致，班级均分处于良好区间，达标率较高，说明整体体质状况稳定。" +
        "从等级分布看，良好与及格段占主体，优秀人数偏少，提升空间集中在中等偏上群体。" +
        "分项数据中，耐力跑项目平均得分明显低于其他项目，不及格人数相对集中，是制约整体成绩的主要因素。",
      highlights: ["达标率保持稳定", "男女均分差距不大"],
      actions: ["下阶段把耐力跑列为教学重点", "对重点关注学生建立跟踪名单"],
    })
  );

  const r1 = await generateClassBrief(cls.id, batch.id);
  ok("来源为 AI", r1?.content.source === "AI", r1?.content.source);
  ok("无降级原因", !r1?.fallbackReason);
  ok("亮点被保留", (r1?.content.highlights.length ?? 0) === 2);

  /* ── 4. 缓存读取 ── */
  console.log("\n[4] 简报应可从库里读回");
  const cached = await findClassBrief(batch.id);
  ok("读回成功", !!cached);
  ok("内容一致", cached?.headline === r1?.content.headline);

  /* ── 5. 非法输出降级 ── */
  console.log("\n[5] 正文过短 → 应降级为模板");
  mockFetch(JSON.stringify({ headline: "太短", body: "很短", highlights: [], actions: [] }));
  const r2 = await generateClassBrief(cls.id, batch.id);
  ok("降级为模板", r2?.content.source === "TEMPLATE", r2?.content.source);
  ok("给出原因", !!r2?.fallbackReason, r2?.fallbackReason?.slice(0, 30));

  /* ── 6. 网络异常降级 ── */
  console.log("\n[6] 网络异常 → 应降级且不抛错");
  globalThis.fetch = (async () => {
    throw new Error("ECONNRESET");
  }) as typeof fetch;
  const r3 = await generateClassBrief(cls.id, batch.id);
  ok("降级为模板", r3?.content.source === "TEMPLATE");
  ok("有正文", (r3?.content.body.length ?? 0) > 0);

  /* ── 7. 无 Key 降级 ── */
  console.log("\n[7] 未配置 Key → 直接模板");
  delete process.env.DEEPSEEK_API_KEY;
  const r4 = await generateClassBrief(cls.id, batch.id);
  ok("降级为模板", r4?.content.source === "TEMPLATE");
  ok("原因含 KEY 提示", r4?.fallbackReason?.includes("DEEPSEEK_API_KEY") === true);

  /* ── 8. 只保留一条记录 ── */
  console.log("\n[8] 多次生成只保留一条简报记录");
  const count = await prisma.aiArtifact.count({ where: { type: "BRIEF", batchId: batch.id } });
  ok("记录数为 1", count === 1, String(count));

  console.log("\n" + "=".repeat(50));

  // 还原备份（或清掉测试产生的记录）
  await prisma.aiArtifact.deleteMany({ where: { type: "BRIEF", batchId: batch.id } });
  if (backup) {
    await prisma.aiArtifact.create({
      data: {
        type: backup.type,
        batchId: backup.batchId,
        studentId: backup.studentId,
        prompt: backup.prompt,
        content: backup.content as never,
        model: backup.model,
        revision: backup.revision,
        createdAt: backup.createdAt,
      },
    });
    console.log("（已还原原有简报）");
  }

  console.log(fail === 0 ? `全部通过：${pass} 项\n` : `通过 ${pass}，失败 ${fail}\n`);
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
