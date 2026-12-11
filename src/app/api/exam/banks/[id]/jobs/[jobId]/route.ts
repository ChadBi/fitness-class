/** 单个出题任务：查询进度 / 推进一步（每步生成一批并即时落草稿）。 */
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { loadOwnedBank } from "@/lib/exam/access";
import { runGenerationStep } from "@/lib/exam/generation";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; jobId: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id, jobId } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const job = await prisma.generationJob.findFirst({
      where: {
        id: jobId,
        bankId: id,
        ...(loaded.session.role === "ADMIN" ? {} : { teacherId: loaded.session.uid }),
      },
      select: { id: true, status: true, created: true, total: true, doneBatches: true, batches: true, round: true, error: true },
    });
    if (!job) return NextResponse.json({ ok: false, error: "任务不存在" }, { status: 404 });
    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const { id, jobId } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const exists = await prisma.generationJob.findFirst({
      where: {
        id: jobId,
        bankId: id,
        ...(loaded.session.role === "ADMIN" ? {} : { teacherId: loaded.session.uid }),
      },
      select: { id: true },
    });
    if (!exists) return NextResponse.json({ ok: false, error: "任务不存在" }, { status: 404 });
    const job = await runGenerationStep(
      jobId,
      loaded.session.uid,
      id,
      loaded.session.role === "ADMIN"
    );
    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return jsonError(err);
  }
}
