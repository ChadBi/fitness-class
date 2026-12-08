/**
 * 交卷事务：唯一一处把「答案 → 分数」的地方。
 *
 * 被两个入口复用：学生手动交卷、教师关闭考试/窗口到期时的自动提交。
 * 幂等：已 SUBMITTED 直接返回，重复调用不会改分。
 * 全部在服务端完成，客户端不提交任何分数。
 */
import { prisma } from "@/lib/db";
import { gradeAttempt, type GradeRow } from "./grade";

export interface SubmitResult {
  ok: boolean;
  already: boolean;
  score?: number;
  totalPoints?: number;
  correctCount?: number;
  wrongCount?: number;
  reason?: string;
}

export async function submitAttempt(attemptId: string): Promise<SubmitResult> {
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        examId: true,
        status: true,
        startedAt: true,
        exam: { select: { status: true } },
      },
    });
    if (!attempt) return { ok: false, already: false, reason: "答卷不存在" };
    if (attempt.status === "SUBMITTED") return { ok: true, already: true };
    if (attempt.exam.status === "DRAFT") {
      return { ok: false, already: false, reason: "考试尚未发布" };
    }

    const [rows, saved] = await Promise.all([
      tx.examQuestion.findMany({
        where: { examId: attempt.examId },
        orderBy: { orderNo: "asc" },
        select: { id: true, orderNo: true, points: true, snapshot: true },
      }),
      tx.examAnswer.findMany({
        where: { attemptId },
        select: { examQuestionId: true, answerText: true },
      }),
    ]);

    const gradeRows: GradeRow[] = rows.map((r) => ({
      examQuestionId: r.id,
      orderNo: r.orderNo,
      points: r.points,
      snapshot: r.snapshot,
    }));
    const answerMap = new Map<string, string | null>();
    for (const a of saved) answerMap.set(a.examQuestionId, a.answerText);
    const graded = gradeAttempt(gradeRows, answerMap);

    const now = new Date();
    const elapsedSec = Math.max(0, Math.round((now.getTime() - attempt.startedAt.getTime()) / 1000));

    // 原子抢占：避免并发交卷与自动收卷重复计分
    const claimed = await tx.examAttempt.updateMany({
      where: { id: attemptId, status: "IN_PROGRESS" },
      data: {
        status: "SUBMITTED",
        submittedAt: now,
        elapsedSec,
        score: graded.score,
        totalPoints: graded.totalPoints,
        correctCount: graded.correctCount,
        wrongCount: graded.wrongCount,
      },
    });
    if (claimed.count === 0) return { ok: true, already: true };

    // 批量重写逐题判分结果，教师统计直接读，不用重算
    await tx.examAnswer.deleteMany({ where: { attemptId } });
    if (graded.details.length > 0) {
      await tx.examAnswer.createMany({
        data: graded.details.map((d) => ({
          attemptId,
          examQuestionId: d.examQuestionId,
          answerText: answerMap.get(d.examQuestionId) ?? null,
          isCorrect: d.isCorrect,
          score: d.score,
        })),
      });
    }

    return {
      ok: true,
      already: false,
      score: graded.score,
      totalPoints: graded.totalPoints,
      correctCount: graded.correctCount,
      wrongCount: graded.wrongCount,
    };
  });
}

/** 关闭考试时，把仍在 IN_PROGRESS 的答卷按已保存答案统一提交 */
export async function autoSubmitPending(examId: string): Promise<number> {
  const pending = await prisma.examAttempt.findMany({
    where: { examId, status: "IN_PROGRESS" },
    select: { id: true },
  });
  let done = 0;
  const CONCURRENCY = 5;
  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    const chunk = pending.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map((a) => submitAttempt(a.id)));
    done += results.filter((r) => r.ok).length;
  }
  return done;
}
