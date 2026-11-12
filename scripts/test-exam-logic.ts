/**
 * AI 出题逻辑自检：不调模型、不连数据库。
 * 覆盖分批切块、Prompt 契约、脏数据归一化、相似度去重。
 * 运行：npm run test:exam:logic
 */
import {
  computeBatchSpecs,
  splitIntoChunks,
  totalQuestions,
  type TypeCounts,
} from "../src/lib/exam/chunk";
import { buildGenerateSystemPrompt, buildGenerateUserPrompt } from "../src/lib/exam/prompt";
import {
  dedupeQuestions,
  normalizeAnswer,
  normalizeGeneratedQuestions,
  stemSimilarity,
} from "../src/lib/exam/questions";
import { MAX_CHARS_PER_CHUNK, MAX_Q_PER_CHUNK, QUESTION_TYPES } from "../src/lib/exam/types";

const NL = String.fromCharCode(10);

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

function countOf(spec: { typeCounts: Partial<TypeCounts> }): number {
  return Object.values(spec.typeCounts).reduce((s: number, n) => s + (n ?? 0), 0);
}

function main() {
  /* ── 1. 分批切块 ── */
  const counts: TypeCounts = {
    SINGLE_CHOICE: 8,
    MULTI_CHOICE: 6,
    TRUE_FALSE: 4,
    FILL_BLANK: 2,
  };
  assert(totalQuestions(counts) === 20, "题目总数统计");

  const para = "第一章 心肺耐力与肺活量的测量方法，以及体重指数的计算口径。" + NL + NL;
  const longText = para.repeat(500); // 约 1.5 万字
  const specs = computeBatchSpecs(longText, counts);
  assert(specs.length >= 2, "长资料应分成多批，实际=" + specs.length);
  assert(specs.every((s) => s.charCount <= MAX_CHARS_PER_CHUNK), "每块不超过 12000 字符");
  assert(specs.every((s) => countOf(s) <= MAX_Q_PER_CHUNK), "每批不超过 10 题");
  assert(specs.reduce((n, s) => n + countOf(s), 0) === 20, "所有批次的题目总数守恒");
  assert(specs.every((s) => s.total === specs.length), "batchTotal 一致");
  const tally: Record<string, number> = {};
  for (const s of specs) {
    for (const [t, c] of Object.entries(s.typeCounts)) tally[t] = (tally[t] ?? 0) + (c ?? 0);
  }
  for (const t of QUESTION_TYPES) assert(tally[t] === counts[t], "题型配额守恒 " + t);
  assert(splitIntoChunks(longText, 3).length >= 2, "切块函数可用");

  // 短资料 + 多题：仍要满足每批 ≤10 题
  const shortSpecs = computeBatchSpecs("很短的一段资料", { ...counts, SINGLE_CHOICE: 20, MULTI_CHOICE: 0, TRUE_FALSE: 0, FILL_BLANK: 0 });
  assert(shortSpecs.every((s) => countOf(s) <= MAX_Q_PER_CHUNK), "短资料也不得单批超过 10 题");
  assert(shortSpecs.reduce((n, s) => n + countOf(s), 0) === 20, "短资料题目总数守恒");

  /* ── 2. Prompt 契约 ── */
  const sys = buildGenerateSystemPrompt();
  assert(sys.includes('{"questions":'), "系统 Prompt 必须要求 JSON 对象而非数组");
  assert(sys.includes("single_choice") && sys.includes("fill_blank"), "包含四种题型名");
  assert(sys.includes("严禁输出简答题"), "明确禁止简答题");
  const user = buildGenerateUserPrompt({
    sourceName: "讲义.pdf",
    spec: specs[0]!,
    difficulty: "MEDIUM",
    topic: "第一章",
    customPrompt: "不要考年份",
  });
  assert(user.includes("讲义.pdf"), "用户 Prompt 带具体资料名");
  assert(user.includes("第 1/" + specs.length + " 批"), "用户 Prompt 带批次编号");
  assert(user.includes("不要考年份"), "教师附加要求被注入");

  /* ── 3. 脏数据归一化 ── */
  const raw: unknown[] = [
    {
      id: "q1", type: "单选题", stem: "肺活量的单位是什么？",
      options: ["A. 毫升", "B、 千克", "C. 秒", "D. 米"],
      answer: "A. 毫升", analysis: "", difficulty: "简单", chapter: "第一章",
    },
    {
      id: "q2", type: "multi_choice", stem: "以下哪些属于有氧项目？",
      options: ["跑步", "游泳", "举重", "跳远"], answer: "C,A", analysis: "", difficulty: "hard", chapter: "",
    },
    {
      id: "q3", type: "true_false", stem: "BMI 与身高无关。",
      options: ["对", "错"], answer: "错误", analysis: "", difficulty: "medium", chapter: "",
    },
    {
      id: "q4", type: "fill_blank", stem: "肺活量的常用单位是____。",
      options: [], answer: "毫升", analysis: "", difficulty: "easy", chapter: "",
    },
    { id: "q5", type: "short_answer", stem: "论述有氧耐力训练原则。", answer: "略", analysis: "" },
    { id: "q6", type: "single_choice", stem: "缺少选项的题", options: [], answer: "A", analysis: "" },
  ];
  const norm = normalizeGeneratedQuestions(raw);
  assert(norm.questions.length === 4, "保留 4 道合规题，实际=" + norm.questions.length);
  assert(norm.skipped === 2, "跳过简答题与缺选项题，实际=" + norm.skipped);
  assert(norm.questions[0]!.options[0] === "毫升", "选项去掉自带编号");
  assert(norm.questions[0]!.answer === "A", "单选答案归一化为字母");
  assert(norm.questions[0]!.difficulty === "EASY", "中文难度标签归一化");
  assert(norm.questions[1]!.answer === "A,C", "多选答案排序去重");
  assert(norm.questions[2]!.options.join("/") === "正确/错误", "判断题选项强制统一");
  assert(norm.questions[2]!.answer === "错误", "判断题答案归一化");
  assert(norm.questions[3]!.options.length === 0, "填空题无选项");
  assert(norm.questions[3]!.answer === "毫升", "填空题答案保留");

  /* ── 4. 去重 ── */
  const dedup = dedupeQuestions([
    { stem: "肺活量的单位是什么？" },
    { stem: "肺活量的单位是什么呢？" },
    { stem: "体重指数如何计算？" },
  ]);
  assert(dedup.kept.length === 2 && dedup.removed === 1, "相似题干被去掉，不同题干保留");
  assert(stemSimilarity("完全相同", "完全相同") === 1, "相同题干相似度为 1");
  assert(dedupeQuestions([{ stem: "肺活量的单位是什么？" }], ["肺活量的单位是什么？"]).removed === 1, "与题库已有题目去重");
  assert(normalizeAnswer("MULTI_CHOICE", "B, A", 4) === "A,B", "多选答案标准化");
  assert(normalizeAnswer("TRUE_FALSE", "不对", 2) === "错误", "判断题否定写法");
  assert(normalizeAnswer("FILL_BLANK", "  毫升  ", 0) === "毫升", "填空答案去掉多余空白");

  console.log(
    "PASS  分批=" + specs.length + "批/20题  Prompt契约=OK  脏数据保留" + norm.questions.length +
    "题/跳过" + norm.skipped + "题  去重=OK"
  );
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
