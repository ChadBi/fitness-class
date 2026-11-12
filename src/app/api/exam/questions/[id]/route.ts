/**
 * 单题：教师审核（DRAFT → PUBLISHED）/ 编辑 / 停用 / 删除。
 *
 * 教师是最终权威：这里不再跑 AI 归一化（教师手填的答案可能是中文短语），
 * 只做长度与类型校验。未 PUBLISHED 的题目不会被 P2 的组卷逻辑选中。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { loadOwnedQuestion } from "@/lib/exam/access";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  stem: z.string().trim().min(1).max(2000).optional(),
  options: z.array(z.string().max(500)).max(8).optional(),
  answer: z.string().trim().min(1).max(500).optional(),
  analysis: z.string().max(2000).nullable().optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
  chapter: z.string().max(100).nullable().optional(),
  points: z.number().min(0).max(100).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "RETIRED"]).optional(),
});

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const loaded = await loadOwnedQuestion(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题目不存在" }, { status: 404 });
    const { session, question } = loaded;

    const data = parsed.data;
    await prisma.question.update({
      where: { id },
      data: {
        ...(data.stem !== undefined ? { stem: data.stem } : {}),
        ...(data.options !== undefined ? { options: data.options } : {}),
        ...(data.answer !== undefined ? { answer: data.answer } : {}),
        ...(data.analysis !== undefined ? { analysis: data.analysis } : {}),
        ...(data.difficulty !== undefined ? { difficulty: data.difficulty } : {}),
        ...(data.chapter !== undefined ? { chapter: data.chapter } : {}),
        ...(data.points !== undefined ? { points: data.points } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });

    if (data.status) {
      await logAudit({
        actorId: session.uid,
        actorName: session.name,
        actorRole: session.role,
        action: "EXAM_QUESTION_REVIEW",
        summary: `题目审核：${question.stem.slice(0, 30)} → ${data.status}`,
        detail: { questionId: id, status: data.status },
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedQuestion(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题目不存在" }, { status: 404 });
    const { session } = loaded;

    // 试卷引用的是快照，删题目只会让 ExamQuestion.questionId 置空，不影响历史成绩
    await prisma.question.delete({ where: { id } });
    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_QUESTION_DELETE",
      summary: "删除题目",
      detail: { questionId: id },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
