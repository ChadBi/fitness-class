/**
 * 学生进入考试：创建/恢复答卷，返回裁剪过答案的题目与已保存的答案。
 *
 * 一人一次靠 @@unique([examId, studentId]) 保证；重复进入只恢复原答卷。
 * 学生端拿到的题目 DTO 绝不含 answer / analysis，解析只在交卷后可见。
 */
import { NextResponse } from "next/server";
import { assertStudent } from "@/lib/auth/guards";
import { jsonError } from "@/lib/api-error";
import { submitAttempt } from "@/lib/exam/submit";
import { toStudentQuestion } from "@/lib/exam/types";
import { examWindow, WINDOW_LABEL } from "@/lib/exam/window";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const session = await assertStudent();
    const student = await prisma.student.findUnique({
      where: { id: session.sid },
      select: { classId: true, status: true },
    });
    if (!student || student.status !== "ACTIVE") {
      return NextResponse.json({ ok: false, error: "账号状态异常" }, { status: 403 });
    }

    const exam = await prisma.exam.findFirst({
      where: { id, classId: student.classId },
      select: {
        id: true,
        title: true,
        status: true,
        startAt: true,
        endAt: true,
        totalPoints: true,
      },
    });
    if (!exam) return NextResponse.json({ ok: false, error: "考试不存在" }, { status: 404 });

    const key = { examId_studentId: { examId: id, studentId: session.sid } };
    const window = examWindow(exam);
    if (window !== "OPEN") {
      // 窗口自然到期时，把自己的未交卷答卷收掉（幂等），保证分数不丢
      const existing = await prisma.examAttempt.findUnique({ where: key, select: { id: true, status: true } });
      if (existing?.status === "IN_PROGRESS") await submitAttempt(existing.id);
      return NextResponse.json(
        {
          ok: false,
          error: `考试${WINDOW_LABEL[window]}`,
          finished: true,
          attemptId: existing?.id ?? null,
        },
        { status: 409 }
      );
    }

    const select = { id: true, status: true, startedAt: true } as const;
    let attempt = await prisma.examAttempt.findUnique({ where: key, select });
    if (!attempt) {
      try {
        attempt = await prisma.examAttempt.create({
          data: { examId: id, studentId: session.sid },
          select,
        });
      } catch (e) {
        // StrictMode 双调用或用户快速双击会让两个请求同时 create。
        // 后者撞唯一约束时改读已创建的那份：既保证一人一次，也不会 500。
        if ((e as { code?: string })?.code !== "P2002") throw e;
        attempt = await prisma.examAttempt.findUnique({ where: key, select });
      }
    }
    if (!attempt) {
      return NextResponse.json({ ok: false, error: "答卷初始化失败，请重试" }, { status: 500 });
    }
    if (attempt.status === "SUBMITTED") {
      return NextResponse.json({ ok: true, status: "SUBMITTED", attemptId: attempt.id });
    }

    const rows = await prisma.examQuestion.findMany({
      where: { examId: id },
      orderBy: { orderNo: "asc" },
      select: { id: true, orderNo: true, points: true, snapshot: true },
    });
    const saved = await prisma.examAnswer.findMany({
      where: { attemptId: attempt.id },
      select: { examQuestionId: true, answerText: true },
    });
    const answers: Record<string, string> = {};
    for (const a of saved) answers[a.examQuestionId] = a.answerText ?? "";

    return NextResponse.json({
      ok: true,
      status: "IN_PROGRESS",
      attemptId: attempt.id,
      startedAt: attempt.startedAt,
      exam: {
        title: exam.title,
        totalPoints: exam.totalPoints,
        startAt: exam.startAt,
        endAt: exam.endAt,
      },
      questions: rows.map(toStudentQuestion),
      answers,
    });
  } catch (err) {
    return jsonError(err);
  }
}
