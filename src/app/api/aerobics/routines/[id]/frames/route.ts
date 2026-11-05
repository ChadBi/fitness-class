/**
 * 取某个套路的模板帧（二进制）。
 *
 * 学生训练时需要它来跟练和评分；教师预览时也需要。
 * 返回 application/octet-stream，前端直接 arrayBuffer 解成 Uint8Array，
 * 不做 base64 编解码——那会让 300KB 变成 400KB 还要多一次转换。
 */

import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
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
        frameData: true,
        frameCount: true,
        sampleFps: true,
        durationMs: true,
        meta: true,
        segments: true,
        templateVersion: true,
        status: true,
      },
    });

    if (!routine) {
      return NextResponse.json({ ok: false, error: "套路不存在" }, { status: 404 });
    }
    // 归档的模板只允许教师查看，学生不应还能开新的训练
    if (routine.status !== "ACTIVE" && session.role === "STUDENT") {
      return NextResponse.json({ ok: false, error: "该套路已停用" }, { status: 404 });
    }

    const body = new Uint8Array(routine.frameData);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(body.byteLength),
        // 模板内容由 templateVersion 标识，版本不变就不会变
        "Cache-Control": "private, max-age=600",
        "X-Routine-Id": routine.id,
        "X-Frame-Count": String(routine.frameCount),
        "X-Sample-Fps": String(routine.sampleFps),
        "X-Duration-Ms": String(routine.durationMs),
        "X-Template-Version": String(routine.templateVersion),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
