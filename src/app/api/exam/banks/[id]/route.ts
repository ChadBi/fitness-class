/** 删除自己名下的题库（题目级联删除；已发布试卷的 bankId 会被置空，不影响历史快照） */
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { loadOwnedBank } from "@/lib/exam/access";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const { session, bank } = loaded;

    await prisma.questionBank.delete({ where: { id } });
    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_BANK_DELETE",
      summary: `删除题库：${bank.title}`,
      classId: bank.classId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
