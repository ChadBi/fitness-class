/**
 * AI 连通性自检（真实调用，不 mock）
 * 用法: node scripts/ai-selftest.mjs
 *
 * 1) 列出账号可用的模型
 * 2) 用当前配置的模型发一次最小请求
 * 3) 校验 JSON 输出是否可用
 */
import fs from "node:fs";

// 读取 .env（不覆盖已有环境变量）
for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const KEY = process.env.DEEPSEEK_API_KEY || "";
const BASE = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

if (!KEY) {
  console.log("✗ 未配置 DEEPSEEK_API_KEY");
  process.exit(1);
}
console.log(`密钥：${KEY.slice(0, 6)}••••${KEY.slice(-4)}`);
console.log(`地址：${BASE}`);
console.log(`模型：${MODEL}\n`);

const H = { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

/* ── 1. 可用模型 ── */
console.log("[1] 查询可用模型");
let available = [];
try {
  const r = await fetch(`${BASE}/models`, { headers: H });
  const t = await r.text();
  if (r.ok) {
    const j = JSON.parse(t);
    available = (j.data || []).map((x) => x.id);
    console.log("  ✓ 可用：" + (available.join(", ") || "(空)"));
  } else {
    console.log(`  ✗ HTTP ${r.status}: ${t.slice(0, 200)}`);
  }
} catch (e) {
  console.log("  ✗ 请求失败：" + e.message);
}

/* ── 2. 最小对话 ── */
console.log(`\n[2] 用 ${MODEL} 发一次最小请求`);
const t0 = Date.now();
let ok2 = false;
try {
  const r = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: "只输出 JSON。" },
        { role: "user", content: '返回 {"ok":true,"msg":"hi"}' },
      ],
      max_tokens: 50,
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });
  const t = await r.text();
  if (r.ok) {
    const j = JSON.parse(t);
    const c = j.choices?.[0]?.message?.content;
    console.log(`  ✓ ${Date.now() - t0} ms，返回：${c}`);
    ok2 = true;
  } else {
    console.log(`  ✗ HTTP ${r.status}（${Date.now() - t0} ms）`);
    console.log("    " + t.slice(0, 300));
    if (available.length) console.log("    提示：当前模型名可能不在可用列表里，可选 " + available.join(" / "));
  }
} catch (e) {
  console.log("  ✗ 请求失败：" + e.message);
}

/* ── 3. 中文 + JSON 结构 ── */
console.log("\n[3] 中文长输出与 JSON 结构");
if (ok2) {
  try {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: "只输出 JSON，不要 markdown。" },
          {
            role: "user",
            content:
              '给一个大学生写 2 条慢跑建议，输出 {"summary":"一句话","tips":["要点1","要点2"]}',
          },
        ],
        max_tokens: 300,
        temperature: 0.3,
        response_format: { type: "json_object" },
      }),
    });
    const j = await r.json();
    const c = j.choices?.[0]?.message?.content;
    const parsed = JSON.parse(c);
    console.log("  ✓ 解析成功");
    console.log("    summary:", parsed.summary);
    console.log("    tips:", JSON.stringify(parsed.tips));
  } catch (e) {
    console.log("  ✗ " + e.message);
  }
} else {
  console.log("  — 跳过（上一步未通过）");
}

console.log("\n" + "=".repeat(48));
console.log(ok2 ? "结论：AI 可用\n" : "结论：AI 不可用，系统会自动降级为内置模板\n");
process.exit(ok2 ? 0 : 1);
