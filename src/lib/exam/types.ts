/**
 * 考试系统的公共契约：题型、资料格式、AI 输出结构、答案裁剪。
 *
 * 这里的字符串常量与 prisma/schema.prisma 的 enum 值一一对应，但不 import
 * @prisma/client 的枚举——这样 scripts/ 下的纯 TS 脚本也能直接引用，
 * 而且 prisma generate 之前本文件不会报类型错。
 *
 * 产品决策：只做 4 类客观题；不设答题时长；不允许补考；资料归教师私有。
 */
import { z } from "zod";

/* ─────────────────────────── 枚举 ─────────────────────────── */

export const QUESTION_TYPES = ["SINGLE_CHOICE", "MULTI_CHOICE", "TRUE_FALSE", "FILL_BLANK"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  SINGLE_CHOICE: "单选题",
  MULTI_CHOICE: "多选题",
  TRUE_FALSE: "判断题",
  FILL_BLANK: "填空题",
};

export const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  EASY: "简单",
  MEDIUM: "中等",
  HARD: "较难",
};

export const MATERIAL_STATUSES = ["UPLOADING", "PARSED", "FAILED"] as const;
export const QUESTION_STATUSES = ["DRAFT", "PUBLISHED", "RETIRED"] as const;
export const EXAM_MODES = ["EXAM", "PRACTICE"] as const;
export const EXAM_STATUSES = ["DRAFT", "PUBLISHED", "CLOSED"] as const;
export const ATTEMPT_STATUSES = ["IN_PROGRESS", "SUBMITTED"] as const;

/* ─────────────────────────── 资料格式 ─────────────────────────── */

export const MATERIAL_EXTS = ["pdf", "docx", "txt", "md", "xlsx"] as const;
export type MaterialExt = (typeof MATERIAL_EXTS)[number];

export const MATERIAL_ACCEPT = ".pdf,.docx,.txt,.md,.xlsx";

export const MIME_BY_EXT: Record<MaterialExt, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** 单个资料上限。nginx 12M / Cloudflare 100M，所以上传必须分片 */
export const MAX_MATERIAL_BYTES = 50 * 1024 * 1024;
/** 解析后的文本上限，超出部分截断，避免撑爆数据库与 prompt */
export const MAX_MATERIAL_CHARS = 200_000;
/** 分批出题（借鉴 exameow chunking.ts） */
export const MAX_CHARS_PER_CHUNK = 12_000;
export const MAX_Q_PER_CHUNK = 10;
/** 单次生成题量上限，配合 chatJSON 的 90s 超时与 4000 max_tokens */
export const MAX_QUESTIONS_PER_GENERATION = 20;

/** 文件名 → 白名单扩展名，防目录穿越与任意文件落盘 */
export function materialExtOf(fileName: string): MaterialExt | null {
  const m = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  if (!m) return null;
  const ext = m[1]!.toLowerCase();
  return (MATERIAL_EXTS as readonly string[]).includes(ext) ? (ext as MaterialExt) : null;
}

/** 分片文件名用的 id：32 位小写 hex，符合 media.ts 的 ID_RE */
export function isMaterialId(id: string): boolean {
  return /^[a-z0-9]{20,40}$/i.test(id);
}

/* ─────────────────────── AI 输出契约 ─────────────────────── */

/**
 * 宽容归一化：模型经常输出「单选题」「score: "2.5"」这类脏数据。
 * 简答题不在本期范围内，返回 null 由生成层过滤掉。
 */
export function normalizeQuestionType(v: unknown): QuestionType | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (s.includes("short") || s.includes("简答")) return null;
  if (s.includes("multi") || s.includes("多选")) return "MULTI_CHOICE";
  if (s.includes("true") || s.includes("false") || s.includes("判断")) return "TRUE_FALSE";
  if (s.includes("fill") || s.includes("blank") || s.includes("填空")) return "FILL_BLANK";
  if (s.includes("single") || s.includes("单选")) return "SINGLE_CHOICE";
  return null;
}

export function normalizeDifficulty(v: unknown): Difficulty {
  const s = String(v ?? "").trim().toLowerCase();
  if (s.includes("easy") || s.includes("简单") || s.includes("易")) return "EASY";
  if (s.includes("hard") || s.includes("困难") || s.includes("难")) return "HARD";
  return "MEDIUM";
}

const lenientString = z.preprocess((v) => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}, z.string());

const lenientOptions = z.preprocess((v) => {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim());
  if (typeof v === "string") {
    return v
      .split(/[\n;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}, z.array(z.string()));

/** 单道 AI 生成题目。生成层会先过滤简答题，再逐条校验 */
export const generatedQuestionSchema = z.object({
  id: lenientString.optional().default(""),
  type: z.preprocess(normalizeQuestionType, z.enum(QUESTION_TYPES)),
  stem: lenientString,
  options: lenientOptions.optional().default([]),
  answer: lenientString,
  analysis: lenientString.optional().default(""),
  difficulty: z.preprocess(normalizeDifficulty, z.enum(DIFFICULTIES)).optional(),
  chapter: lenientString.optional().default(""),
});
export type GeneratedQuestion = z.infer<typeof generatedQuestionSchema>;

/**
 * chatJSON 强制 response_format: json_object，返回值只能是对象，
 * 所以出题 Prompt 必须要求 {"questions": [...]}，不能用 exameow 的顶层数组。
 */
export const generatedExamSchema = z.object({
  questions: z.array(generatedQuestionSchema).min(1, "模型没有返回任何题目"),
});
export type GeneratedExam = z.infer<typeof generatedExamSchema>;

/* ─────────────────────── 题目快照与学生 DTO ─────────────────────── */

/** 发布考试时冻结到 ExamQuestion.snapshot 的内容 */
export const questionSnapshotSchema = z.object({
  type: z.enum(QUESTION_TYPES),
  stem: z.string(),
  options: z.array(z.string()).default([]),
  answer: z.string(),
  analysis: z.string().default(""),
  chapter: z.string().nullable().optional(),
  difficulty: z.enum(DIFFICULTIES).nullable().optional(),
});
export type QuestionSnapshot = z.infer<typeof questionSnapshotSchema>;

/**
 * 学生可见题目。绝不能包含 answer / analysis。
 * 学生端所有出题、答题、报告接口都只走这个 DTO，答案只在交卷后另行下发。
 */
export interface StudentQuestion {
  id: string;
  orderNo: number;
  type: QuestionType;
  stem: string;
  options: string[];
  points: number;
  chapter: string | null;
}

export function toStudentQuestion(row: {
  id: string;
  orderNo: number;
  points: number;
  snapshot: unknown;
}): StudentQuestion {
  const s = questionSnapshotSchema.parse(row.snapshot);
  return {
    id: row.id,
    orderNo: row.orderNo,
    type: s.type,
    stem: s.stem,
    options: s.options,
    points: row.points,
    chapter: s.chapter ?? null,
  };
}
