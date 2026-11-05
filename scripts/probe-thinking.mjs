/**
 * 探测如何关闭 / 降低思考模式
 * 用法: node scripts/probe-thinking.mjs
 *
 * 对同一段 prompt 依次尝试不同的参数写法，比较：
 *   是否报错 · 是否有 reasoning_content · 耗时 · 输出是否正常
 */
import fs from "node:fs";

for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const KEY = process.env.DEEPSEEK_API_KEY;
const BASE = process.env.DEEPSEEK_BASE_URL;
const MODEL = process.env.DEEPSEEK_MODEL;

const SYSTEM = "你是高校体育教研室的秘书，只输出 JSON，不要 markdown。";
const USER = `班级：计算机2301班，实测40人，均分68.3，达标率77.5%，优秀率0%，良好5人、及格26人、不及格9人。
薄弱项：女生800米均分42.5（不及格14人）、男生1000米均分46.4（不及格13人）、男生引体向上均分47.4（不及格11人）。
重点关注35人。请写一段 200 字左右的班级体质分析。
输出 {"headline":"一句话","body":"正文","highlights":["..."],"actions":["..."]}`;

const variants = [
  { name: "基线（不加任何参数）", body: {} },
  { name: "reasoning_effort: none", body: { reasoning_effort: "none" } },
  { name: "reasoning_effort: minimal", body: { reasoning_effort: "minimal" } },
  { name: "reasoning_effort: low", body: { reasoning_effort: "low" } },
  { name: "thinking.type = disabled", body: { thinking: { type: "disabled" } } },
  { name: "enable_thinking: false", body: { enable_thinking: false } },
  { name: "chat_template_kwargs.enable_thinking", body: { chat_template_kwargs: { enable_thinking: false } } },
  { name: "extra_body.enable_thinking", body: { extra_body: { enable_thinking: false } } },
];

async function call(extra) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: USER },
      ],
      temperature: 0.3,
      max_tokens: 4000,
      response_format: { type: "json_object" },
      ...extra,
    }),
  });
  const ms = Date.now() - t0;
  const text = await res.text();

  if (!res.ok) {
    return { ok: false, ms, status: res.status, err: text.slice(0, 160) };
  }
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return { ok: false, ms, status: res.status, err: "响应非 JSON" };
  }
  const ch = j.choices?.[0];
  const msg = ch?.message ?? {};
  const reasoning = msg.reasoning_content ?? msg.reasoning ?? "";
  const content = msg.content ?? "";
  const usage = j.usage ?? {};

  let parsed = null;
  try {
    parsed = JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    /* ignore */
  }

  return {
    ok: true,
    ms,
    status: res.status,
    hasReasoning: typeof reasoning === "string" && reasoning.length > 0,
    reasoningLen: typeof reasoning === "string" ? reasoning.length : 0,
    contentLen: content.length,
    finish: ch?.finish_reason,
    jsonOk: !!parsed,
    bodyLen: parsed?.body?.length ?? 0,
    usage,
  };
}

console.log(`\n模型：${MODEL}`);
console.log(`地址：${BASE}\n`);
console.log("变体".padEnd(34) + "耗时".padStart(7) + "  思考  正文   JSON  说明");
console.log("-".repeat(92));

const results = [];
for (const v of variants) {
  try {
    const r = await call(v.body);
    results.push({ v, r });
    if (!r.ok) {
      console.log(v.name.padEnd(34) + `${r.ms}ms`.padStart(7) + `  ✗ ${r.status} ${r.err}`);
    } else {
      console.log(
        v.name.padEnd(34) +
          `${r.ms}ms`.padStart(7) +
          `  ${r.hasReasoning ? "有" + String(r.reasoningLen).padStart(5) : "无   "}` +
          `  ${String(r.contentLen).padStart(4)}` +
          `  ${r.jsonOk ? "✓" : "✗"}` +
          `   finish=${r.finish} tokens=${r.usage?.completion_tokens ?? "?"}`
      );
    }
  } catch (e) {
    console.log(v.name.padEnd(34) + "  请求异常：" + e.message);
  }
}

console.log("\n" + "=".repeat(92));
const good = results.filter((x) => x.r.ok && x.r.jsonOk);
const noThink = good.filter((x) => !x.r.hasReasoning);
const fastest = [...good].sort((a, b) => a.r.ms - b.r.ms)[0];

console.log(`可用且输出正常：${good.length} / ${variants.length}`);
if (noThink.length) {
  console.log("能完全关掉思考的写法：");
  noThink.forEach((x) => console.log(`  · ${x.v.name}  (${x.r.ms}ms)`));
} else {
  console.log("没有找到能完全关掉思考的写法，最快的是：");
  if (fastest) console.log(`  · ${fastest.v.name}  (${fastest.r.ms}ms，思考 ${fastest.r.reasoningLen} 字)`);
}
console.log("");
