/**
 * 格式遵循性压测
 * 用法: npx tsx scripts/format-probe.ts [每项次数]
 *
 * 用真实的 system + user prompt、真实数据，反复调用，统计：
 *   - 一次就拿到纯 JSON 的比例
 *   - 需要剥 ```json 围栏 才能解析的比例
 *   - 需要截取 { } 才能解析的比例
 *   - 完全拿不到 JSON（会降级）的比例
 *   - 延迟与 token 消耗
 */
import fs from "node:fs";

for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const N = Number(process.argv[2] ?? 10);
/** 可选：--only=advice|brief  --temp=0.1 */
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1];
const TEMP = Number(process.argv.find((a) => a.startsWith("--temp="))?.split("=")[1] ?? 0.3);

const FAIL_DUMP: string[] = [];

type Verdict = "strict" | "fence" | "extract" | "fail";

function classify(raw: string): { verdict: Verdict; detail: string } {
  const t = raw.trim();

  try {
    JSON.parse(t);
    return { verdict: "strict", detail: "直接解析成功" };
  } catch {
    /* next */
  }

  const unfenced = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (unfenced !== t) {
    try {
      JSON.parse(unfenced);
      return { verdict: "fence", detail: "剥掉代码围栏后可解析" };
    } catch {
      /* next */
    }
  }

  const s = t.indexOf("{");
  const e = t.lastIndexOf("}");
  if (s >= 0 && e > s) {
    try {
      JSON.parse(t.slice(s, e + 1));
      return { verdict: "extract", detail: "截取 { } 后可解析" };
    } catch {
      /* next */
    }
  }

  // 判断失败形态
  const marks: string[] = [];
  if (/^#{1,3}\s/.test(t) || t.includes("\n## ")) marks.push("markdown 标题");
  if (/\|.*\|/.test(t)) marks.push("表格");
  if (/\*\*/.test(t)) marks.push("粗体");
  if (/^\s*[-*]\s/m.test(t)) marks.push("列表符号");
  return { verdict: "fail", detail: marks.length ? marks.join("+") : "无 JSON 结构" };
}

async function call(system: string, user: string) {
  const t0 = Date.now();
  const res = await fetch(`${process.env.DEEPSEEK_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: TEMP,
      max_tokens: 4000,
      response_format: { type: "json_object" },
      reasoning_effort: "none",
      thinking: { type: "disabled" },
    }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) {
    return { ok: false, ms, raw: "", tokens: 0, err: `HTTP ${res.status}` };
  }
  const j = await res.json();
  const msg = j.choices?.[0]?.message ?? {};
  return {
    ok: true,
    ms,
    raw: msg.content ?? "",
    tokens: j.usage?.completion_tokens ?? 0,
    reasoning: (msg.reasoning_content ?? "").length,
    finish: j.choices?.[0]?.finish_reason,
  };
}

async function main() {
  const { PrismaClient } = await import("@prisma/client");
  const { buildFacts } = await import("../src/lib/ai/advice");
  const { SYSTEM_PROMPT, buildUserPrompt } = await import("../src/lib/ai/advice");
  const { buildClassFacts, BRIEF_SYSTEM, buildBriefPrompt } = await import("../src/lib/ai/brief");
  const prisma = new PrismaClient();

  const cls = await prisma.classGroup.findFirst({
    where: { name: { contains: "2301" } },
    select: { id: true, name: true },
  });
  const batch = await prisma.batch.findFirst({
    where: { classId: cls!.id },
    orderBy: { testDate: "desc" },
    select: { id: true },
  });
  const student = await prisma.student.findFirst({
    where: { classId: cls!.id, gender: "F" },
    orderBy: { studentNo: "asc" },
    select: { id: true },
  });

  const sFacts = await buildFacts(student!.id, batch!.id);
  const cFacts = await buildClassFacts(cls!.id, batch!.id);

  const allCases = [
    {
      name: "训练建议", key: "advice",
      system: SYSTEM_PROMPT,
      user: buildUserPrompt(sFacts!),
      expectKeys: ["summary", "weaknesses", "plan"],
    },
    {
      name: "班级简报", key: "brief",
      system: BRIEF_SYSTEM,
      user: buildBriefPrompt(cFacts!),
      expectKeys: ["headline", "body"],
    },
  ];

  const cases = ONLY ? allCases.filter((c) => c.key === ONLY) : allCases;

  console.log(`\n模型：${process.env.DEEPSEEK_MODEL}   思考：off   温度：${TEMP}`);
  console.log(`每项重复 ${N} 次\n`);

  const summary: Array<{ name: string; counts: Record<Verdict, number>; avgMs: number; avgTok: number; shapeFail: number }> = [];

  for (const c of cases) {
    console.log(`── ${c.name} ──`);
    const counts: Record<Verdict, number> = { strict: 0, fence: 0, extract: 0, fail: 0 };
    let totalMs = 0;
    let totalTok = 0;
    let shapeFail = 0;

    for (let i = 1; i <= N; i++) {
      const r = await call(c.system, c.user);
      if (!r.ok) {
        counts.fail++;
        console.log(`  ${String(i).padStart(2)}. ✗ 请求失败 ${r.err}`);
        continue;
      }
      const { verdict, detail } = classify(r.raw);
      counts[verdict]++;
      totalMs += r.ms;
      totalTok += r.tokens;

      // 结构检查：必需字段是否齐全
      let shapeOk = true;
      try {
        const cleaned = r.raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        const obj = JSON.parse(cleaned.slice(cleaned.indexOf("{"), cleaned.lastIndexOf("}") + 1));
        shapeOk = c.expectKeys.every((k) => k in obj);
      } catch {
        shapeOk = false;
      }
      if (verdict !== "fail" && !shapeOk) shapeFail++;

      if (verdict === "fail") {
        FAIL_DUMP.push(`\n===== ${c.name} 第 ${i} 次失败 =====\n${r.raw.slice(0, 1200)}`);
      }

      const flag =
        verdict === "strict" ? "✓" : verdict === "fence" ? "~围栏" : verdict === "extract" ? "~提取" : "✗失败";
      console.log(
        `  ${String(i).padStart(2)}. ${flag.padEnd(6)} ${String(r.ms).padStart(5)}ms  ${String(r.tokens).padStart(4)}tok  ${detail}${shapeOk ? "" : "  [字段缺失]"}`
      );
    }

    const done = N;
    const pct = (v: number) => `${((v / done) * 100).toFixed(0)}%`;
    console.log(
      `  小结：一次通过 ${pct(counts.strict)} · 需兜底 ${pct(counts.fence + counts.extract)} · 失败 ${pct(counts.fail)}` +
        ` · 均延迟 ${Math.round(totalMs / Math.max(1, N - counts.fail))}ms · 均 ${Math.round(totalTok / Math.max(1, N - counts.fail))} tokens`
    );
    if (shapeFail) console.log(`  注意：${shapeFail} 次 JSON 可解析但字段不全`);
    console.log("");

    summary.push({ name: c.name, counts, avgMs: totalMs / Math.max(1, N - counts.fail), avgTok: totalTok / Math.max(1, N - counts.fail), shapeFail });
  }

  console.log("=".repeat(72));
  console.log("汇总");
  console.log("=".repeat(72));
  for (const s of summary) {
    const t = N;
    console.log(
      `${s.name}：一次通过 ${s.counts.strict}/${t}，兜底救回 ${s.counts.fence + s.counts.extract}/${t}，最终失败 ${s.counts.fail}/${t}` +
        `　平均 ${Math.round(s.avgMs)}ms / ${Math.round(s.avgTok)} tokens`
    );
  }
  const totalFail = summary.reduce((a, s) => a + s.counts.fail, 0);
  const totalRuns = N * cases.length;
  console.log(
    `\n综合：${totalRuns} 次调用中，${totalFail} 次需要降级（${((totalFail / totalRuns) * 100).toFixed(1)}%），` +
      `${summary.reduce((a, s) => a + s.counts.fence + s.counts.extract, 0)} 次靠兜底救回`
  );
  console.log("");

  if (FAIL_DUMP.length) {
    fs.writeFileSync("format-failures.txt", FAIL_DUMP.join("\n"), "utf8");
    console.log(`失败样本已写入 format-failures.txt（${FAIL_DUMP.length} 条）\n`);
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
