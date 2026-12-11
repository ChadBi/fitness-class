/**
 * 题库题目：批量保存 AI 生成的草稿 / 列表。
 *
 * 前端把各批次题目攒齐后一次性提交，服务端在这里做**最终**校验：
 * 再归一化一遍、与题库已有题目做 stem 相似度去重，然后全部以 DRAFT 落库。
 * 只有教师审核通过（PATCH status=PUBLISHED）的题目才允许进试卷。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { AI_MODEL } from "@/lib/ai/client";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { loadOwnedBank } from "@/lib/exam/access";
import { PROMPT_REVISION } from "@/lib/exam/prompt";
import { dedupeQuestions, normalizeGeneratedQuestions } from "@/lib/exam/questions";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const saveSchema = z.object({
  questions: z.array(z.unknown()).min(1).max(100),
  materialId: z.string().trim().min(1).optional(),
});

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const { session, bank } = loaded;

    const materialId = parsed.data.materialId ?? null;
    if (materialId) {
      const own = await prisma.kbDocument.findFirst({
        where: {
          id: materialId,
          ...(session.role === "ADMIN"
            ? {}
            : {
                OR: [
                  { ownerId: session.uid, scope: "TEACHER_PRIVATE" as const },
                  { scope: "PUBLIC" as const },
                ],
              }),
        },
        select: { id: true },
      });
      if (!own) return jsonBadRequest("来源资料不存在");
    }

    const { questions, skipped } = normalizeGeneratedQuestions(parsed.data.questions);
    if (questions.length === 0) {
      return jsonBadRequest("没有可用的题目：模型输出均不合规或都是简答题");
    }

    const existing = await prisma.question.findMany({
      where: { bankId: id, status: { not: "RETIRED" } },
      select: { stem: true },
    });
    const { kept, removed } = dedupeQuestions(questions, existing.map((q) => q.stem));
    if (kept.length === 0) return jsonBadRequest("这些题目与题库已有内容重复，没有新增");

    await prisma.question.createMany({
      data: kept.map((q) => ({
        bankId: id,
        type: q.type,
        stem: q.stem,
        options: q.options,
        answer: q.answer,
        analysis: q.analysis,
        difficulty: q.difficulty,
        chapter: q.chapter,
        source: "AI" as const,
        aiModel: AI_MODEL,
        promptRev: PROMPT_REVISION,
        status: "DRAFT" as const,
        materialId,
      })),
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_QUESTIONS_GENERATE",
      summary: `AI 出题：${bank.title} 新增 ${kept.length} 道草稿`,
      detail: { bankId: id, created: kept.length, skipped, duplicates: removed },
    });

    return NextResponse.json({ ok: true, created: kept.length, skipped, duplicates: removed });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });

    const questions = await prisma.question.findMany({
      where: { bankId: id },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        type: true,
        stem: true,
        options: true,
        answer: true,
        analysis: true,
        difficulty: true,
        chapter: true,
        points: true,
        status: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ ok: true, questions });
  } catch (err) {
    return jsonError(err);
  }
}
