/**
 * 真实模型出题闭环验证：chatJSON → Prompt 契约 → 归一化。
 *
 * 不连数据库、不写任何业务数据；只验证「模型真实输出能否被我们接住」。
 * 用法: npm run ai:exam-real
 *
 * 环境变量必须在 import AI 客户端之前注入（client.ts 在模块顶层读 DEEPSEEK_MODEL），
 * 所以这里沿用项目其它 real 脚本的做法：手动加载 .env + 动态 import。
 */
import fs from "node:fs";

const NL = String.fromCharCode(10);
for (const line of fs.readFileSync(".env", "utf8").split(NL)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq < 1) continue;
  const key = t.slice(0, eq).trim();
  const value = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  if (key && !process.env[key]) process.env[key] = value;
}

const MATERIAL = [
  "第一章 体质健康测试基础",
  "肺活量是评价呼吸机能的常用指标，大学组测试中通常以毫升为单位记录。",
  "体重指数 BMI 由体重与身高计算得到，用于评价身体形态，不直接衡量心肺耐力。",
  "50 米跑主要反映速度素质，800 米（女）与 1000 米（男）主要反映耐力素质。",
  "坐位体前屈用于评价柔韧性，测试时不得突然发力前推。",
  "国家学生体质健康标准中，单项得分与权重相乘后累加得到总分。",
].join(NL);

async function main() {
  const { aiConfig, chatJSON, pingAI } = await import("../src/lib/ai/client");
  const { computeBatchSpecs } = await import("../src/lib/exam/chunk");
  const { buildGenerateSystemPrompt, buildGenerateUserPrompt } = await import("../src/lib/exam/prompt");
  const { normalizeGeneratedQuestions } = await import("../src/lib/exam/questions");

  const cfg = aiConfig();
  console.log("模型配置：" + (cfg.enabled ? cfg.model + "（" + cfg.keyHint + "）" : "未配置密钥"));
  if (!cfg.enabled) throw new Error("未配置 DEEPSEEK_API_KEY");

  const ping = await pingAI();
  console.log("连通性：" + (ping.ok ? "正常 " + ping.ms + "ms" : "失败 " + ping.message));

  const counts = { SINGLE_CHOICE: 2, MULTI_CHOICE: 1, TRUE_FALSE: 1, FILL_BLANK: 1 };
  const specs = computeBatchSpecs(MATERIAL, counts);
  console.log("分批：" + specs.length + " 批");
  const spec = specs[0]!;

  const t0 = Date.now();
  const ai = await chatJSON<unknown>({
    system: buildGenerateSystemPrompt(),
    user: buildGenerateUserPrompt({
      sourceName: "体质健康测试讲义.txt",
      spec,
      difficulty: "MEDIUM",
    }),
    maxTokens: 3000,
  });
  const ms = Date.now() - t0;

  const envelope = ai as { questions?: unknown } | null;
  if (!envelope || !Array.isArray(envelope.questions)) {
    throw new Error("模型没有返回 {questions:[...]} 结构");
  }
  const raw = envelope.questions as unknown[];
  const { questions, skipped } = normalizeGeneratedQuestions(raw);
  console.log(
    "生成耗时：" + ms + "ms；模型返回 " + raw.length + " 题，归一化保留 " + questions.length + " 题，丢弃 " + skipped + " 题"
  );
  if (questions.length === 0) throw new Error("所有题目都不合规");

  for (const q of questions) {
    console.log("  [" + q.type + "] " + q.stem.slice(0, 40) + " | 选项 " + q.options.length + " | 答案 " + q.answer);
  }
  const bad = questions.filter((q) => !q.answer || (q.type === "MULTI_CHOICE" && !q.answer.includes(",")));
  if (bad.length) throw new Error("存在答案不合规的题目");
  console.log("PASS  真实模型出题契约与归一化均正常");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
