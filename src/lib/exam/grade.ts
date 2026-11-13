/**
 * 交卷判分（纯函数，不碰数据库，便于单测）。
 *
 * 决策：只做 4 类客观题，交卷同步判分即最终分，没有简答题、没有待判分状态。
 * 分数一律服务端算——客户端只提交答案文本，绝不提交分数。
 */
import { questionSnapshotSchema, type QuestionSnapshot, type QuestionType } from "./types";

/** 全角转半角，不写正则以免跨工具转义出错 */
function foldWidth(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x3000) out += " ";
    else if (c >= 0xff01 && c <= 0xff5e) out += String.fromCharCode(c - 0xfee0);
    else out += ch;
  }
  return out;
}

function lettersOf(s: string): string[] {
  return s.toUpperCase().match(/[A-H]/g) ?? [];
}

/** 学生答案与标准答案走同一套归一化，避免口径不一致 */
export function normalizeAnswerText(type: QuestionType, raw: string | null | undefined, optionCount: number): string {
  const s = foldWidth((raw ?? "").trim());
  if (!s) return "";
  switch (type) {
    case "SINGLE_CHOICE": {
      const first = lettersOf(s)[0];
      return first && first.charCodeAt(0) - 65 < optionCount ? first : s.toUpperCase();
    }
    case "MULTI_CHOICE": {
      const set = Array.from(new Set(lettersOf(s)))
        .filter((l) => l.charCodeAt(0) - 65 < optionCount)
        .sort();
      return set.length ? set.join(",") : "";
    }
    case "TRUE_FALSE": {
      if (/不对|错误|错|否|false|×|✗/i.test(s)) return "错误";
      if (/正确|对|是|true|√|✓/i.test(s)) return "正确";
      return "";
    }
    case "FILL_BLANK":
      // 教师可用 | 分隔多个等价答案；判分时去空格与标点，容忍全半角与大小写
      return s.replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
  }
}

export interface GradedDetail {
  examQuestionId: string;
  orderNo: number;
  type: QuestionType;
  stem: string;
  options: string[];
  correctAnswer: string;
  userAnswer: string;
  analysis: string;
  chapter: string | null;
  isCorrect: boolean;
  points: number;
  score: number;
}

export interface GradeSummary {
  details: GradedDetail[];
  score: number;
  totalPoints: number;
  correctCount: number;
  wrongCount: number;
}

export interface GradeRow {
  examQuestionId: string;
  orderNo: number;
  points: number;
  snapshot: unknown;
}

/** 逐题判分并汇总。空答案按答错计，不会抛异常 */
export function gradeAttempt(rows: GradeRow[], answers: Map<string, string | null>): GradeSummary {
  const details: GradedDetail[] = [];
  let score = 0;
  let totalPoints = 0;
  let correctCount = 0;
  let wrongCount = 0;

  for (const row of rows) {
    const snap: QuestionSnapshot = questionSnapshotSchema.parse(row.snapshot);
    const rawAnswer = answers.get(row.examQuestionId) ?? null;
    const userAnswer = foldWidth((rawAnswer ?? "").trim());
    const given = normalizeAnswerText(snap.type, rawAnswer, snap.options.length);
    const accepted =
      snap.type === "FILL_BLANK"
        ? snap.answer
            .split("|")
            .map((a) => normalizeAnswerText(snap.type, a, snap.options.length))
            .filter(Boolean)
        : [normalizeAnswerText(snap.type, snap.answer, snap.options.length)];
    const isCorrect = given.length > 0 && accepted.includes(given);

    const points = Number(row.points) || 0;
    const gained = isCorrect ? points : 0;
    score += gained;
    totalPoints += points;
    if (isCorrect) correctCount++;
    else wrongCount++;

    details.push({
      examQuestionId: row.examQuestionId,
      orderNo: row.orderNo,
      type: snap.type,
      stem: snap.stem,
      options: snap.options,
      correctAnswer: snap.type === "FILL_BLANK" ? snap.answer.replace(/\|/g, " / ") : snap.answer,
      userAnswer,
      analysis: snap.analysis,
      chapter: snap.chapter ?? null,
      isCorrect,
      points,
      score: gained,
    });
  }

  return { details, score, totalPoints, correctCount, wrongCount };
}
