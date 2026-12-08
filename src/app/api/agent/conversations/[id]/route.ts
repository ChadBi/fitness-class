/** 单个智能体会话：获取历史消息 / 改名 / 删除。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const session = await assertUser();
    const conv = await prisma.agentConversation.findFirst({
      where: { id, userId: session.uid },
      select: {
        id: true,
        title: true,
        messages: {
          orderBy: { createdAt: "asc" },
          take: 100,
          select: {
            id: true,
            sender: true,
            content: true,
            toolCalls: true,
            citations: true,
            cards: true,
            model: true,
            createdAt: true,
          },
        },
      },
    });
    if (!conv) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    return NextResponse.json({ ok: true, conversation: conv });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const session = await assertUser();
    const body = await req.json().catch(() => null);
    const parsed = z.object({ title: z.string().trim().min(1).max(80) }).safeParse(body);
    if (!parsed.success) return jsonBadRequest("标题不能为空");

    const updated = await prisma.agentConversation.updateMany({
      where: { id, userId: session.uid },
      data: { title: parsed.data.title },
    });
    if (updated.count === 0) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const session = await assertUser();
    const deleted = await prisma.agentConversation.deleteMany({
      where: { id, userId: session.uid },
    });
    if (deleted.count === 0) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
