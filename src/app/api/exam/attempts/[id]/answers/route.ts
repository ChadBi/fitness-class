/** 逐题自动保存（断点续答）。答案只写文本，分数服务端算。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertStudent } from "@/lib/auth/guards";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { isExamOpen } from "@/lib/exam/window";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().max(2000),
});

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    const { questionId, answer } = parsed.data;

    const session = await assertStudent();
    const attempt = await prisma.examAttempt.findFirst({
      where: { id, studentId: session.sid },
      select: {
        id: true,
        examId: true,
        status: true,
        exam: { select: { status: true, startAt: true, endAt: true } },
      },
    });
    if (!attempt) return NextResponse.json({ ok: false, error: "答卷不存在" }, { status: 404 });
    if (attempt.status !== "IN_PROGRESS") return jsonBadRequest("已交卷，不能再修改答案");
    if (!isExamOpen(attempt.exam)) return jsonBadRequest("考试开放时间已结束，请交卷");

    const question = await prisma.examQuestion.findFirst({
      where: { id: questionId, examId: attempt.examId },
      select: { id: true },
    });
    if (!question) {
      return NextResponse.json({ ok: false, error: "题目不属于本次考试" }, { status: 400 });
    }

    await prisma.examAnswer.upsert({
      where: { attemptId_examQuestionId: { attemptId: id, examQuestionId: questionId } },
      create: { attemptId: id, examQuestionId: questionId, answerText: answer },
      update: { answerText: answer },
    });

    return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    return jsonError(err);
  }
}
