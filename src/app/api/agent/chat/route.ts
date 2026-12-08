/**
 * 智能体对话接口（SSE 流式返回）：
 *  - 鉴权：assertUser()（含封号与强制改密拦截）
 *  - 限流：AGENT_LIMIT（20 次 / 5 分钟）
 *  - 持久化：自动创建或续接归属当前用户的 AgentConversation，并保存双端消息
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
import { AGENT_LIMIT, agentKey, isLocked, lockSeconds, recordFailure } from "@/lib/auth/rate-limit";
import { chronologicalHistory } from "@/lib/agent/history";
import { runAgentTurn } from "@/lib/agent/llm";
import type { AgentStreamEvent } from "@/lib/agent/types";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const chatSchema = z.object({
  conversationId: z.string().trim().min(1).optional(),
  message: z.string().trim().min(1, "请输入问题").max(2000, "问题长度不能超过 2000 字"),
});

export async function POST(req: Request) {
  try {
    const session = await assertUser();
    const rKey = agentKey(session.uid);
    if (isLocked(rKey, AGENT_LIMIT)) {
      const secs = lockSeconds(rKey, AGENT_LIMIT);
      return NextResponse.json(
        { ok: false, error: `提问过于频繁，请 ${secs} 秒后再试` },
        { status: 429 }
      );
    }
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    const { message } = parsed.data;
    // 合法请求才计入限流，避免坏请求（或探测脚本）把正常用户锁在外面
    recordFailure(rKey, AGENT_LIMIT.windowMs);

    let conversationId = parsed.data.conversationId;
    if (conversationId) {
      const owned = await prisma.agentConversation.findFirst({
        where: { id: conversationId, userId: session.uid },
        select: { id: true },
      });
      if (!owned) return NextResponse.json({ ok: false, error: "会话不存在" }, { status: 404 });
    } else {
      const created = await prisma.agentConversation.create({
        data: {
          userId: session.uid,
          role: session.role,
          title: message.slice(0, 28),
        },
        select: { id: true },
      });
      conversationId = created.id;
    }

    // 先取最近 16 条再反转：原先的 asc + take 16 在长会话里永远只回放最早的 10 条，
    // 导致多轮对话越聊越「失忆」。
    const recentMessages = await prisma.agentMessage.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 16,
      select: { sender: true, content: true },
    });
    const prevMessages = chronologicalHistory(recentMessages);

    await prisma.agentMessage.create({
      data: {
        conversationId,
        sender: "USER",
        content: message,
      },
    });

    const history = prevMessages.map((m) => ({
      role: m.sender === "USER" ? ("user" as const) : ("assistant" as const),
      content: m.content,
    }));

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (ev: AgentStreamEvent) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        };
        send({ type: "meta", conversationId });
        try {
          const result = await runAgentTurn({
            session,
            history,
            userMessage: message,
            signal: req.signal,
            emit: send,
          });
          const saved = await prisma.agentMessage.create({
            data: {
              conversationId,
              sender: "ASSISTANT",
              content: result.content,
              toolCalls: result.toolCalls as never,
              citations: result.citations as never,
              cards: result.cards as never,
              model: result.model,
            },
            select: { id: true },
          });
          await prisma.agentConversation.update({
            where: { id: conversationId },
            data: { updatedAt: new Date() },
          });
          send({ type: "done", messageId: saved.id, model: result.model });
        } catch (e) {
          const msg = e instanceof Error ? e.message.slice(0, 180) : "智能体调用失败";
          send({ type: "error", message: msg });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
