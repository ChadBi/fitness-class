/**
 * 大文档分批出题（借鉴 exameow frontend/src/utils/chunking.ts，按本项目需求简化）。
 *
 * 为什么必须分批：chatJSON 单次 90s 超时、max_tokens 默认 4000，
 * 一次让模型出 20 题必然被截断；资料超过上下文窗口时也会被截断。
 *
 * 两条硬约束：每块 ≤12000 字符、每批 ≤10 题。题型配额按轮转方式铺开，
 * 避免同一批全是同一种题型；配合 prompt 里的「第 i/N 批」提示减少重复。
 */
import {
  MAX_CHARS_PER_CHUNK,
  MAX_Q_PER_CHUNK,
  QUESTION_TYPES,
  type QuestionType,
} from "./types";

export type TypeCounts = Record<QuestionType, number>;

export interface BatchSpec {
  index: number;
  /** 实际批数（切块结果可能少于目标批数） */
  total: number;
  text: string;
  charCount: number;
  typeCounts: Partial<TypeCounts>;
}

export function emptyTypeCounts(): TypeCounts {
  return QUESTION_TYPES.reduce((acc, t) => {
    acc[t] = 0;
    return acc;
  }, {} as TypeCounts);
}

export function totalQuestions(counts: TypeCounts): number {
  return QUESTION_TYPES.reduce((sum, t) => sum + (counts[t] || 0), 0);
}

/** 轮转铺开题型：单 3 多 2 判 1 → [单,多,判,单,多,单] */
function buildTypeQueue(counts: TypeCounts, total: number): QuestionType[] {
  const remaining = { ...counts };
  const queue: QuestionType[] = [];
  while (queue.length < total) {
    let added = false;
    for (const t of QUESTION_TYPES) {
      if (queue.length >= total) break;
      if ((remaining[t] ?? 0) > 0) {
        queue.push(t);
        remaining[t] = (remaining[t] ?? 0) - 1;
        added = true;
      }
    }
    if (!added) break;
  }
  return queue;
}

/**
 * 把资料切成 n 块：优先按空行分段，段数不够再按单行；
 * 块数仍不足时把最长的块对半切，尽量凑够批数。
 * 最后按字符数兜底截断（中文按字符算，不按字节）。
 */
export function splitIntoChunks(text: string, n: number): string[] {
  if (n <= 1) return [text.slice(0, MAX_CHARS_PER_CHUNK)];

  const paras = text
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  const units = paras.length >= n ? paras : text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const source = units.length ? units : [text];
  const target = Math.ceil(text.length / n);

  const chunks: string[] = [];
  let current = "";
  for (const unit of source) {
    if (current && current.length + unit.length > target && chunks.length < n - 1) {
      chunks.push(current);
      current = unit;
    } else {
      current += (current ? "\n\n" : "") + unit;
    }
  }
  if (current) chunks.push(current);
  if (chunks.length === 0) chunks.push(text);

  while (chunks.length < n) {
    let biggest = 0;
    for (let i = 1; i < chunks.length; i++) {
      if (chunks[i]!.length > chunks[biggest]!.length) biggest = i;
    }
    const c = chunks[biggest]!;
    if (c.length < 160) break; // 文本太短，再切反而把句子切碎
    const mid = Math.floor(c.length / 2);
    const nl = c.indexOf("\n", mid);
    const cut = nl > 0 && nl < c.length - 1 ? nl + 1 : mid;
    chunks.splice(biggest, 1, c.slice(0, cut), c.slice(cut));
  }

  return chunks.map((c) => (c.length > MAX_CHARS_PER_CHUNK ? c.slice(0, MAX_CHARS_PER_CHUNK) : c));
}

/** 生成每一批的「资料片段 + 题型配额」。参数相同则结果稳定，前端可据此逐批请求 */
export function computeBatchSpecs(text: string, counts: TypeCounts): BatchSpec[] {
  const total = totalQuestions(counts);
  const body = text.trim();
  if (total === 0 || !body) return [];

  const byChars = Math.ceil(body.length / MAX_CHARS_PER_CHUNK);
  const byQuestions = Math.ceil(total / MAX_Q_PER_CHUNK);
  const wanted = Math.max(1, byChars, byQuestions);
  const chunks = splitIntoChunks(body, wanted);
  // 资料很短却要出很多题时，切不出足够块；循环复用片段，保证「每批 ≤10 题」
  // 不被打破。不同批次靠 prompt 的「第 i/N 批」提示 + 保存时去重来避免重复。
  const base = chunks.slice();
  const needed = Math.ceil(total / MAX_Q_PER_CHUNK);
  let k = 0;
  while (chunks.length < needed && base.length > 0) {
    chunks.push(base[k % base.length]!);
    k++;
  }
  const n = chunks.length;
  const queue = buildTypeQueue(counts, total);
  const perBatch = Math.ceil(total / n);

  const raw: Array<{ text: string; typeCounts: Partial<TypeCounts> }> = [];
  let cursor = 0;
  for (let i = 0; i < n && cursor < total; i++) {
    const count = i === n - 1 ? total - cursor : Math.min(perBatch, total - cursor);
    const typeCounts: Partial<TypeCounts> = {};
    for (let k = 0; k < count && cursor < total; k++) {
      const t = queue[cursor++]!;
      typeCounts[t] = (typeCounts[t] ?? 0) + 1;
    }
    raw.push({ text: chunks[i]!, typeCounts });
  }

  return raw.map((r, i) => ({
    index: i,
    total: raw.length,
    text: r.text,
    charCount: r.text.length,
    typeCounts: r.typeCounts,
  }));
}
