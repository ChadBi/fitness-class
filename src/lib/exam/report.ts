/**
 * 交卷后的报告：服务端算薄弱点 + AI 写评语与建议 + 故障降级。
 *
 * 设计要点：
 *  - 薄弱点由服务端按章节聚合，**不依赖模型**，AI 挂了也一定有
 *  - AI 只负责 summary / suggestions 两段文字，输出严格 JSON 对象
 *  - 报告懒生成：交卷事务里不碰模型，第一次打开报告页时才生成，绝不阻塞交卷
 *  - 任何模型错误都降级成静态文案并照样落库，学生永远看得到报告
 */
import { chatJSONWithModel } from "@/lib/ai/client";
import { prisma } from "@/lib/db";
import { gradeAttempt, type GradeRow, type GradedDetail } from "./grade";
import { questionSnapshotSchema } from "./types";

export const REPORT_REVISION = 1;

export interface WeakPoint {
  chapter: string;
  wrongCount: number;
  totalCount: number;
  accuracy: number;
}

/** 纯函数：按章节聚合错题率，按错题数降序 */
export function computeWeakPoints(details: Array<{ chapter: string | null; isCorrect: boolean }>): WeakPoint[] {
  const map = new Map<string, { wrong: number; total: number }>();
  for (const d of details) {
    const key = d.chapter?.trim() || "未分章";
    const cur = map.get(key) ?? { wrong: 0, total: 0 };
    cur.total += 1;
    if (!d.isCorrect) cur.wrong += 1;
    map.set(key, cur);
  }
  return Array.from(map, ([chapter, v]) => ({
    chapter,
    wrongCount: v.wrong,
    totalCount: v.total,
    accuracy: v.total ? Math.round(((v.total - v.wrong) / v.total) * 100) / 100 : 0,
  })).sort((a, b) => b.wrongCount - a.wrongCount || a.accuracy - b.accuracy);
}

const SYSTEM_PROMPT = [
  "你是学习分析助手。根据学生的逐题作答情况，写一段简短评语和几条针对性建议。",
  "只输出一个合法 JSON 对象，格式为 {\"summary\": \"...\", \"suggestions\": \"...\"}。",
  "不要输出 markdown、解释文字或顶层数组。",
  "评语不超过 120 字，客观、具体、鼓励为主，不要编造题目里没有的知识点。",
  "建议 2–4 条，每条一行，针对答错的知识点，用简体中文。",
].join("\n");

interface AiReportText {
  summary: string;
  suggestions: string;
}

function buildUserPrompt(
  meta: { score: number; totalPoints: number; correctCount: number; totalCount: number },
  weakPoints: WeakPoint[],
  details: GradedDetail[]
): string {
  const lines = [
    `得分：${meta.score} / ${meta.totalPoints}；答对 ${meta.correctCount} / ${meta.totalCount} 题`,
    "",
    "薄弱环节（服务端统计）：",
    ...weakPoints.map((w) => `- ${w.chapter}：${w.wrongCount}/${w.totalCount} 题答错，正确率 ${Math.round(w.accuracy * 100)}%`),
    "",
    "逐题情况（最多 30 题）：",
  ];
  for (const d of details.slice(0, 30)) {
    lines.push(
      `${d.orderNo + 1}. [${d.type}] ${d.stem.slice(0, 70)} | 学生答案：${d.userAnswer || "未作答"} | 正确答案：${d.correctAnswer} | ${d.isCorrect ? "对" : "错"}`
    );
  }
  return lines.join("\n");
}

function fallbackText(meta: { score: number; totalPoints: number; correctCount: number; totalCount: number }, weak: WeakPoint[]): AiReportText {
  const rate = meta.totalCount ? Math.round((meta.correctCount / meta.totalCount) * 100) : 0;
  const summary = `本次共 ${meta.totalCount} 题，答对 ${meta.correctCount} 题（正确率 ${rate}%），得分 ${meta.score} / ${meta.totalPoints}。`;
  const suggestions = weak.length
    ? weak.slice(0, 3).map((w) => `复习「${w.chapter}」相关内容，重点看本次答错的 ${w.wrongCount} 道题。`).join("\n")
    : "继续保持，结合解析把每道题的考点再过一遍。";
  return { summary, suggestions };
}

export interface PreloadedReportInput {
  meta: { score: number; totalPoints: number; correctCount: number; totalCount: number };
  weakPoints: WeakPoint[];
  details: GradedDetail[];
}

/**
 * 取（或首次生成）某次答卷的报告。并发调用靠 upsert 兜底。
 * 返回 null 表示答卷不存在或尚未交卷。
 * 瞬时 AI 故障时返回降级文案但不持久化，下次打开可自动重试 AI。
 */
export async function ensureExamReport(attemptId: string, preloaded?: PreloadedReportInput) {
  let meta: PreloadedReportInput["meta"];
  let weakPoints: WeakPoint[];
  let details: GradedDetail[];

  if (preloaded) {
    const existing = await prisma.examReport.findUnique({ where: { attemptId } });
    if (existing) return existing;
    ({ meta, weakPoints, details } = preloaded);
  } else {
    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        examId: true,
        status: true,
        score: true,
        totalPoints: true,
        correctCount: true,
        exam: { select: { title: true } },
        answers: {
          select: { examQuestionId: true, answerText: true },
        },
      },
    });
    if (!attempt || attempt.status !== "SUBMITTED") return null;

    const existing = await prisma.examReport.findUnique({ where: { attemptId } });
    if (existing) return existing;

    const rows: GradeRow[] = await prisma.examQuestion.findMany({
      where: { examId: attempt.examId },
      orderBy: { orderNo: "asc" },
      select: { id: true, orderNo: true, points: true, snapshot: true },
    }).then((list) => list.map((r) => ({
      examQuestionId: r.id,
      orderNo: r.orderNo,
      points: r.points,
      snapshot: r.snapshot,
    })));

    const answerMap = new Map<string, string | null>();
    for (const a of attempt.answers) answerMap.set(a.examQuestionId, a.answerText);
    const graded = gradeAttempt(rows, answerMap);
    details = graded.details;
    weakPoints = computeWeakPoints(details);
    meta = {
      score: attempt.score ?? graded.score,
      totalPoints: attempt.totalPoints ?? graded.totalPoints,
      correctCount: attempt.correctCount ?? graded.correctCount,
      totalCount: details.length,
    };
  }

  let text = fallbackText(meta, weakPoints);
  let model: string | null = null;
  try {
    const aiRes = await chatJSONWithModel<AiReportText>({
      system: SYSTEM_PROMPT,
      user: buildUserPrompt(meta, weakPoints, details),
      maxTokens: 1200,
    });
    const ai = aiRes.data;
    if (ai && typeof ai.summary === "string" && typeof ai.suggestions === "string") {
      text = { summary: ai.summary.slice(0, 500), suggestions: ai.suggestions.slice(0, 1000) };
      model = aiRes.model;
    }
  } catch (e) {
    // 模型不可用就保留静态文案，绝不让报告页 500
    console.warn("[exam report] AI 生成失败，使用降级文案：", e instanceof Error ? e.message : e);
  }

  if (!model) {
    return {
      id: "",
      attemptId,
      summary: text.summary,
      suggestions: text.suggestions,
      weakPoints: weakPoints as never,
      model: null,
      revision: REPORT_REVISION,
      createdAt: new Date(),
    };
  }

  return prisma.examReport.upsert({
    where: { attemptId },
    create: {
      attemptId,
      summary: text.summary,
      suggestions: text.suggestions,
      weakPoints: weakPoints as never,
      model,
      revision: REPORT_REVISION,
    },
    update: {},
  });
}

/** 报告页用：把快照解析成安全的可展示结构（学生端只能看自己那份） */
export function toReportDetails(rows: GradeRow[], answers: Map<string, string | null>): GradedDetail[] {
  // 跳过脏快照，保证报告页不会因为一条坏数据整体 500
  const safe = rows.filter((r) => questionSnapshotSchema.safeParse(r.snapshot).success);
  return gradeAttempt(safe, answers).details;
}
