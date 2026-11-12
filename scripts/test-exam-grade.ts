/**
 * 判分、薄弱点、考试窗口的纯逻辑自检（不连数据库、不调模型）。
 * 运行：npm run test:exam:grade
 */
import { gradeAttempt, normalizeAnswerText, type GradeRow } from "../src/lib/exam/grade";
import { computeWeakPoints } from "../src/lib/exam/report";
import { examWindow, isExamOpen } from "../src/lib/exam/window";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

function snap(
  type: string,
  stem: string,
  options: string[],
  answer: string,
  chapter: string | null,
  analysis = ""
) {
  return { type, stem, options, answer, analysis, chapter, difficulty: "MEDIUM" };
}

const rows: GradeRow[] = [
  {
    examQuestionId: "q1", orderNo: 0, points: 2,
    snapshot: snap("SINGLE_CHOICE", "肺活量的单位是什么？", ["毫升", "千克", "秒", "米"], "A", "第一章", "以毫升记录"),
  },
  {
    examQuestionId: "q2", orderNo: 1, points: 3,
    snapshot: snap("MULTI_CHOICE", "以下哪些属于有氧项目？", ["跑步", "游泳", "举重", "跳远"], "A,B", "第二章"),
  },
  {
    examQuestionId: "q3", orderNo: 2, points: 2,
    snapshot: snap("TRUE_FALSE", "BMI 与身高无关。", ["正确", "错误"], "错误", "第一章"),
  },
  {
    examQuestionId: "q4", orderNo: 3, points: 3,
    snapshot: snap("FILL_BLANK", "肺活量的单位是____。", [], "毫升", "第三章"),
  },
];

/* ── 1. 答案归一化 ── */
assert(normalizeAnswerText("MULTI_CHOICE", "B, A", 4) === "A,B", "多选乱序答案归一化");
assert(normalizeAnswerText("TRUE_FALSE", "不对", 2) === "错误", "判断题否定写法");
assert(normalizeAnswerText("FILL_BLANK", "  毫升  ", 0) === "毫升", "填空去空白");
assert(normalizeAnswerText("SINGLE_CHOICE", "B. 千克", 4) === "B", "单选带文字的答案");

/* ── 2. 全对 ── */
const allRight = gradeAttempt(rows, new Map([
  ["q1", "A"],
  ["q2", "B,A"],
  ["q3", "不对"],
  ["q4", " 毫升 "],
]));
assert(allRight.totalPoints === 10, "满分 10");
assert(allRight.score === 10, "全对得 10 分");
assert(allRight.correctCount === 4 && allRight.wrongCount === 0, "全对计数");
assert(allRight.details.length === 4, "逐题明细条数");
assert(allRight.details[0]!.analysis === "以毫升记录", "解析随明细返回");

/* ── 3. 部分正确：q1 对(2) + q4 对(3)，q2 漏选、q3 答错 ── */
const partial = gradeAttempt(rows, new Map([
  ["q1", "A"],
  ["q2", "A"],
  ["q3", "正确"],
  ["q4", "毫升"],
]));
assert(partial.score === 5, "部分正确得分 5，实际=" + partial.score);
assert(partial.correctCount === 2 && partial.wrongCount === 2, "部分正确计数");
assert(partial.details.find((d) => d.examQuestionId === "q2")!.isCorrect === false, "多选漏选判错");

/* ── 4. 空答案按错 ── */
const blank = gradeAttempt(rows, new Map());
assert(blank.score === 0 && blank.wrongCount === 4, "未作答按答错");

/* ── 5. 薄弱点按章节聚合 ── */
const weak = computeWeakPoints(partial.details);
assert(weak.length === 3, "三个章节，实际=" + weak.length);
assert(weak[0]!.chapter === "第一章" || weak[0]!.chapter === "第二章", "错题多的章节排前面");
const first = weak.find((w) => w.chapter === "第一章")!;
assert(first.totalCount === 2 && first.wrongCount === 1, "第一章 2 题错 1 题");

/* ── 6. 开放窗口（不限答题时长，只看 startAt/endAt） ── */
const now = new Date();
const base = { status: "PUBLISHED", startAt: null, endAt: null };
assert(examWindow(base, now) === "OPEN" && isExamOpen(base, now), "无时间限制时开放");
assert(examWindow({ status: "DRAFT", startAt: null, endAt: null }, now) === "DRAFT", "未发布");
assert(examWindow({ status: "CLOSED", startAt: null, endAt: null }, now) === "CLOSED", "已关闭");
assert(
  examWindow({ status: "PUBLISHED", startAt: new Date(now.getTime() + 3600000), endAt: null }, now) === "UPCOMING",
  "未到开始时间"
);
assert(
  examWindow({ status: "PUBLISHED", startAt: null, endAt: new Date(now.getTime() - 1000) }, now) === "ENDED",
  "已过结束时间"
);

console.log("PASS  判分全对/部分/空答案 10/5/0 分 · 薄弱点聚合 · 窗口 5 种状态");
