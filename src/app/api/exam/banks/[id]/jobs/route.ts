/** 出题任务：创建 / 列出未完成任务（刷新页面后据此续跑）。 */
import { NextResponse } from "next/server";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { loadOwnedBank } from "@/lib/exam/access";
import { createGenerationJob, generationInputSchema, listActiveJobs } from "@/lib/exam/generation";
import { totalQuestions } from "@/lib/exam/chunk";
import { MAX_QUESTIONS_PER_GENERATION } from "@/lib/exam/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const { session } = loaded;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = generationInputSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const total = totalQuestions(parsed.data.typeCounts);
    if (total < 1 || total > MAX_QUESTIONS_PER_GENERATION) {
      return jsonBadRequest(`单次出题数量需在 1–${MAX_QUESTIONS_PER_GENERATION} 之间`);
    }

    const job = await createGenerationJob(
      id,
      session.uid,
      {
        typeCounts: parsed.data.typeCounts,
        difficulty: parsed.data.difficulty,
        ...(parsed.data.topic ? { topic: parsed.data.topic } : {}),
        ...(parsed.data.customPrompt ? { customPrompt: parsed.data.customPrompt } : {}),
      },
      session.role === "ADMIN"
    );
    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const jobs = await listActiveJobs(
      id,
      loaded.session.uid,
      loaded.session.role === "ADMIN"
    );
    return NextResponse.json({ ok: true, jobs });
  } catch (err) {
    return jsonError(err);
  }
}
