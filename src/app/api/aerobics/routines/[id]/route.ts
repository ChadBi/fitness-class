/**
 * 套路元信息读取与停用。
 *
 * 元信息与帧数据分成两个请求：
 *   元信息（含 meta.aspect、segments）只有几 KB，先拿到就能画参照、算分段；
 *   帧数据是几百 KB 的二进制，单独一个请求，可以走缓存。
 * 合在一起要么得 base64（体积 +33%），要么得把 JSON 和二进制塞进同一个响应，都不划算。
 *
 * 停用刻意做成软删除而不是 DELETE 行：
 *   - AerobicSession.routineId 是 onDelete: Restrict，有训练记录时硬删会直接失败；
 *   - 历史训练记录必须还能解释「当时跟的是哪套动作」。
 */

import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { assertTeacher, assertUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await assertUser();
    const { id } = await ctx.params;

    const routine = await prisma.aerobicRoutine.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        description: true,
        level: true,
        frameCount: true,
        sampleFps: true,
        durationMs: true,
        meta: true,
        segments: true,
        templateVersion: true,
        status: true,
        createdAt: true,
      },
    });

    if (!routine) {
      return NextResponse.json({ ok: false, error: "套路不存在" }, { status: 404 });
    }
    if (routine.status !== "ACTIVE" && session.role === "STUDENT") {
      return NextResponse.json({ ok: false, error: "该套路已停用" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, routine });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await assertTeacher();
    const { id } = await ctx.params;

    const routine = await prisma.aerobicRoutine.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        status: true,
        createdById: true,
        _count: { select: { sessions: true } },
      },
    });
    if (!routine) {
      return NextResponse.json({ ok: false, error: "套路不存在" }, { status: 404 });
    }

    if (session.role === "TEACHER" && routine.createdById !== session.uid) {
      return NextResponse.json(
        { ok: false, error: "只能停用本人录制的套路" },
        { status: 403 }
      );
    }

    if (routine.status === "ARCHIVED") {
      return NextResponse.json({ ok: true, alreadyArchived: true });
    }

    await prisma.aerobicRoutine.update({
      where: { id },
      data: { status: "ARCHIVED" },
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "AEROBICS_ARCHIVE",
      summary: `停用健美操模板：${routine.name}（保留 ${routine._count.sessions} 条历史记录）`,
      detail: { routineId: id, retainedSessions: routine._count.sessions },
    });

    return NextResponse.json({
      ok: true,
      // 告知调用方历史记录仍在，避免误以为「删干净了」
      retainedSessions: routine._count.sessions,
    });
  } catch (err) {
    return jsonError(err);
  }
}
