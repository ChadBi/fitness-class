/** 智能体会话列表与新建（严格归属当前登录用户）。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await assertUser();
    const items = await prisma.agentConversation.findMany({
      where: { userId: session.uid },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, title: true, updatedAt: true },
    });
    return NextResponse.json({ ok: true, conversations: items });
  } catch (err) {
    return jsonError(err);
  }
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
});

export async function POST(req: Request) {
  try {
    const session = await assertUser();
    let title = "新对话";
    try {
      const body = await req.json();
      const parsed = createSchema.safeParse(body);
      if (parsed.success && parsed.data.title) title = parsed.data.title;
    } catch {
      /* 空 body 允许 */
    }
    const conv = await prisma.agentConversation.create({
      data: { userId: session.uid, role: session.role, title },
      select: { id: true, title: true, updatedAt: true },
    });
    return NextResponse.json({ ok: true, conversation: conv });
  } catch (err) {
    return jsonError(err);
  }
}
