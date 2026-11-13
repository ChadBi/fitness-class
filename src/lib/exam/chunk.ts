/**
 * 多资料分批出题规划（v2）。
 *
 * 两条硬约束：每批文本 ≤12000 字、每批 ≤10 题。
 * 与 v1 的区别：
 *  - 全文切片，块间重叠，绝不把资料尾部整段丢掉，也不再 slice(0, 12000) 截断；
 *  - 支持多份资料，按份平均分配题数，各份都从首尾到中间均匀取片段；
 *  - 批次与片段一一对应，前端/服务端按 index 逐步推进；补题轮次换片段起点。
 */
import {
  MAX_CHARS_PER_CHUNK,
  MAX_Q_PER_CHUNK,
  QUESTION_TYPES,
  type QuestionType,
} from "./types";

export type TypeCounts = Record<QuestionType, number>;

const OVERLAP_CHARS = 200;
/** 单份资料最多切几个批次，控制单次出题的模型调用次数 */
const MAX_BATCHES_PER_MATERIAL = 6;

export interface MaterialSource {
  id: string;
  fileName: string;
  text: string;
}

export interface BatchSpec {
  index: number;
  total: number;
  materialId: string;
  sourceName: string;
  text: string;
  charCount: number;
  typeCounts: Partial<TypeCounts>;
  /** 补题轮次：>0 时换片段起点，避免与上一轮重复 */
  round: number;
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
 * 全文切片：顺序扫过整篇文本，块间留 200 字重叠，尽量在换行处断句。
 * 返回覆盖全文的所有块，不丢尾部、不做静默截断。
 */
export function splitFullText(text: string): string[] {
  const body = text.trim();
  if (!body) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < body.length) {
    let end = Math.min(start + MAX_CHARS_PER_CHUNK, body.length);
    if (end < body.length) {
      const nl = body.lastIndexOf("\n", end);
      if (nl > start + MAX_CHARS_PER_CHUNK * 0.6) end = nl + 1;
    }
    chunks.push(body.slice(start, end));
    if (end >= body.length) break;
    start = Math.max(end - OVERLAP_CHARS, start + 1);
  }
  return chunks;
}

/**
 * 兼容旧调用方：尽量切成 n 块，全文覆盖。
 * 旧实现会为凑批数复用片段并截断每块，这里改为按长度均分且不丢内容。
 */
export function splitIntoChunks(text: string, n: number): string[] {
  const full = splitFullText(text);
  if (n <= 1 || full.length <= n) return full;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * full.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * full.length) / n));
    out.push(full.slice(from, to).join("\n\n"));
  }
  return out;
}

/** 按份平均分配题数，余数依次给前面的资料 */
export function allocateByMaterial(total: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(total / count);
  const extra = total % count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

/** 从全文片段里均匀取 n 个（含首尾）；round 换起点用于补题 */
function evenlyPick(chunks: string[], n: number, round: number): string[] {
  if (chunks.length === 0 || n <= 0) return [];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const base = n === 1 ? 0 : Math.round((i * (chunks.length - 1)) / (n - 1));
    out.push(chunks[(base + round) % chunks.length]!);
  }
  return out;
}

/**
 * 生成每一批的「资料片段 + 题型配额」。
 * 兼容旧签名 computeBatchSpecs(text: string, counts)；新调用传多份资料。
 */
export function computeBatchSpecs(
  input: string | MaterialSource[],
  counts: TypeCounts,
  round = 0
): BatchSpec[] {
  const materials: MaterialSource[] =
    typeof input === "string"
      ? [{ id: "single", fileName: "资料", text: input }]
      : input.filter((m) => !!m.text?.trim());

  const total = totalQuestions(counts);
  if (total === 0 || materials.length === 0) return [];

  const queue = buildTypeQueue(counts, total);
  const allocated = allocateByMaterial(total, materials.length);
  let cursor = 0;
  const raw: Omit<BatchSpec, "index" | "total">[] = [];

  materials.forEach((material, mi) => {
    const n = allocated[mi] ?? 0;
    if (n <= 0) return;
    const chunks = splitFullText(material.text);
    if (chunks.length === 0) return;

    // 每批最多 10 题，所以短资料要复用片段凑够批数，保证题目总数守恒
    const byQuestionLimit = Math.ceil(n / MAX_Q_PER_CHUNK);
    const batchCount = Math.max(
      Math.min(n, MAX_BATCHES_PER_MATERIAL, Math.max(1, chunks.length)),
      byQuestionLimit
    );
    const picked = evenlyPick(chunks, batchCount, round);
    const perBatch = Math.ceil(n / batchCount);
    let left = n;

    for (let j = 0; j < batchCount && left > 0; j++) {
      const take = Math.min(perBatch, MAX_Q_PER_CHUNK, left);
      const typeCounts: Partial<TypeCounts> = {};
      for (let k = 0; k < take && cursor < total; k++) {
        const t = queue[cursor++]!;
        typeCounts[t] = (typeCounts[t] ?? 0) + 1;
      }
      const text = picked[j] ?? chunks[0]!;
      raw.push({
        materialId: material.id,
        sourceName: material.fileName,
        text,
        charCount: text.length,
        typeCounts,
        round,
      });
      left -= take;
    }
  });

  return raw.map((r, i) => ({ ...r, index: i, total: raw.length }));
}
