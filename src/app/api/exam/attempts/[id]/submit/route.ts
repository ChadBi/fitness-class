/** 手动交卷（幂等）。判分事务在 submitAttempt 里，分数全部服务端算。 */
import { NextResponse } from "next/server";
import { assertStudent } from "@/lib/auth/guards";
import { jsonError } from "@/lib/api-error";
import { submitAttempt } from "@/lib/exam/submit";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const session = await assertStudent();
    const attempt = await prisma.examAttempt.findFirst({
      where: { id, studentId: session.sid },
      select: { id: true },
    });
    if (!attempt) return NextResponse.json({ ok: false, error: "答卷不存在" }, { status: 404 });

    const result = await submitAttempt(id);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.reason ?? "交卷失败" }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      attemptId: id,
      already: result.already,
      score: result.score,
      totalPoints: result.totalPoints,
      correctCount: result.correctCount,
      wrongCount: result.wrongCount,
    });
  } catch (err) {
    return jsonError(err);
  }
}
