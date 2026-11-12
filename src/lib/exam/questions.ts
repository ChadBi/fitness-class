/**
 * AI 题目的归一化与去重。
 *
 * 模型输出永远当脏数据看：题型写成中文、分值写成字符串、选项自带编号、
 * 答案写成「B. 肺活量」、多选题漏逗号……都要在这里兜住，绝不能让 500 冒到前端。
 * 不合规的题目直接丢弃并计数，不进题库。
 */
import {
  generatedQuestionSchema,
  normalizeQuestionType,
  type Difficulty,
  type QuestionType,
} from "./types";

export interface NormalizedQuestion {
  type: QuestionType;
  stem: string;
  options: string[];
  answer: string;
  analysis: string;
  difficulty: Difficulty;
  chapter: string | null;
}

export interface NormalizeResult {
  questions: NormalizedQuestion[];
  /** 被丢弃的脏数据 / 简答题数量 */
  skipped: number;
}

const OPTION_LABEL_RE = /^\s*(?:\(?[A-Ha-h]\)|[A-Ha-h][.、．:：])\s*/;

/** 模型爱在选项里自带 "A. "，去掉后由前端统一渲染编号 */
export function stripOptionLabel(text: string): string {
  return text.replace(OPTION_LABEL_RE, "").trim();
}

function lettersOf(answer: string): string[] {
  return (answer.toUpperCase().match(/[A-H]/g) ?? []).slice();
}

/** 把答案标准化成判分可直接比对的形式 */
export function normalizeAnswer(type: QuestionType, raw: string, optionCount: number): string {
  const answer = raw.trim();
  switch (type) {
    case "SINGLE_CHOICE": {
      const first = lettersOf(answer)[0];
      return first && first.charCodeAt(0) - 65 < optionCount ? first : "";
    }
    case "MULTI_CHOICE": {
      const set = Array.from(new Set(lettersOf(answer)))
        .filter((l) => l.charCodeAt(0) - 65 < optionCount)
        .sort();
      return set.length >= 2 ? set.join(",") : "";
    }
    case "TRUE_FALSE": {
      if (/不对|错误|错|否|false|×|✗/i.test(answer)) return "错误";
      if (/正确|对|是|true|√|✓/i.test(answer)) return "正确";
      return "";
    }
    case "FILL_BLANK":
      return answer.replace(/\s+/g, " ").trim();
  }
}

/** 逐题校验 + 归一化。简答题、缺题干、缺答案、选项不合法一律丢弃 */
export function normalizeGeneratedQuestions(raw: unknown[]): NormalizeResult {
  const questions: NormalizedQuestion[] = [];
  let skipped = 0;

  for (const item of raw) {
    // 本期不做简答题，模型若违规输出直接跳过
    const rawType = (item as Record<string, unknown> | null)?.type;
    if (normalizeQuestionType(rawType) === null) {
      skipped++;
      continue;
    }

    const parsed = generatedQuestionSchema.safeParse(item);
    if (!parsed.success) {
      skipped++;
      continue;
    }
    const q = parsed.data;
    const stem = q.stem.trim();
    if (!stem) {
      skipped++;
      continue;
    }

    let options: string[];
    if (q.type === "TRUE_FALSE") {
      options = ["正确", "错误"];
    } else if (q.type === "FILL_BLANK") {
      options = [];
    } else {
      options = q.options.map(stripOptionLabel).filter(Boolean);
      if (options.length < 2) {
        skipped++;
        continue;
      }
    }

    const answer = normalizeAnswer(q.type, q.answer, options.length);
    if (!answer) {
      skipped++;
      continue;
    }

    questions.push({
      type: q.type,
      stem,
      options,
      answer,
      analysis: q.analysis.trim(),
      difficulty: q.difficulty ?? "MEDIUM",
      chapter: q.chapter?.trim() || null,
    });
  }

  return { questions, skipped };
}

/* ─────────────────────────── 去重 ─────────────────────────── */

function normalizedStem(stem: string): string {
  return stem.replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
}

function bigrams(s: string): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

/** 二元组 Jaccard 相似度：比纯编辑距离更抗语序变化，且不需要额外依赖 */
export function stemSimilarity(a: string, b: string): number {
  const x = normalizedStem(a);
  const y = normalizedStem(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const bx = bigrams(x);
  const by = bigrams(y);
  if (!bx.size || !by.size) return 0;
  let intersection = 0;
  for (const g of bx) if (by.has(g)) intersection++;
  return intersection / (bx.size + by.size - intersection);
}

export const DEDUPE_THRESHOLD = 0.72;

/** 与本批次已接收题目、以及题库已有题目一起去重 */
export function dedupeQuestions<T extends { stem: string }>(
  list: T[],
  existingStems: string[] = []
): { kept: T[]; removed: number } {
  const accepted = existingStems.slice();
  const kept: T[] = [];
  let removed = 0;
  for (const q of list) {
    if (accepted.some((s) => stemSimilarity(s, q.stem) >= DEDUPE_THRESHOLD)) {
      removed++;
      continue;
    }
    accepted.push(q.stem);
    kept.push(q);
  }
  return { kept, removed };
}
