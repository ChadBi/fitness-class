/**
 * 套路模板列表与创建。
 *
 * 传输格式刻意用 multipart/form-data 而不是 JSON：
 *   模板帧是二进制，塞进 JSON 要么转 base64（体积 +33%），
 *   要么变成一个几十万元素的数组（序列化开销巨大）。
 *   直接把 Uint8Array 当 Blob 传，服务端 arrayBuffer 一下就能入库。
 *
 * 也不用 Server Action：默认 body 上限 1MB，3 分钟的模板约 300KB 但
 * 5 分钟的套路会超。Route Handler 没有这个限制，我们自己做 8MB 上限。
 */

import { NextResponse } from "next/server";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { assertTeacher, assertUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { BYTES_PER_FRAME } from "@/lib/pose/template";
import { createRoutineSchema, firstIssue } from "@/lib/pose/validate";

export const runtime = "nodejs";
/** 模板写入后不常变，允许浏览器短暂缓存 */
export const dynamic = "force-dynamic";

/** 单次上传上限。3 分钟 10Hz 约 300KB，8MB 足够覆盖 5 分钟以上 */
const MAX_FRAME_BYTES = 8 * 1024 * 1024;

export async function GET() {
  try {
    await assertUser();

    const routines = await prisma.aerobicRoutine.findMany({
      where: { status: "ACTIVE" },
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
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ ok: true, routines });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await assertTeacher();

    const form = await req.formData();
    const metaRaw = form.get("meta");
    const frames = form.get("frames");

    if (typeof metaRaw !== "string") {
      return jsonBadRequest("缺少模板元信息（meta）");
    }
    if (!(frames instanceof Blob)) {
      return jsonBadRequest("缺少模板帧数据（frames）");
    }
    if (frames.size === 0) {
      return jsonBadRequest("模板帧数据为空");
    }
    if (frames.size > MAX_FRAME_BYTES) {
      return jsonBadRequest(
        `模板过大（${(frames.size / 1024 / 1024).toFixed(1)}MB），单次上限 8MB`
      );
    }

    let metaJson: unknown;
    try {
      metaJson = JSON.parse(metaRaw);
    } catch {
      return jsonBadRequest("模板元信息不是合法 JSON");
    }

    const parsed = createRoutineSchema.safeParse(metaJson);
    if (!parsed.success) {
      return jsonBadRequest(firstIssue(parsed.error));
    }
    const data = parsed.data;

    const bytes = new Uint8Array(await frames.arrayBuffer());
    const expected = data.frameCount * BYTES_PER_FRAME;
    if (bytes.byteLength !== expected) {
      return jsonBadRequest(
        `帧数据长度不符：声明 ${data.frameCount} 帧应为 ${expected} 字节，实际 ${bytes.byteLength} 字节`
      );
    }

    const created = await prisma.aerobicRoutine.create({
      data: {
        name: data.name,
        description: data.description ?? null,
        level: data.level,
        frameData: bytes,
        frameCount: data.frameCount,
        sampleFps: data.sampleFps,
        durationMs: data.durationMs,
        meta: data.meta,
        segments: data.segments,
        createdById: session.uid,
      },
      select: { id: true, name: true, durationMs: true },
    });

    // 录制模板会直接影响所有学生看到的「标准动作」，属于事后可能被追问的操作
    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "AEROBICS_RECORD",
      summary: `录制健美操模板：${created.name}（${(created.durationMs / 1000).toFixed(1)}s）`,
      detail: { routineId: created.id, frameCount: data.frameCount, sampleFps: data.sampleFps },
    });

    return NextResponse.json({ ok: true, routine: created });
  } catch (err) {
    return jsonError(err);
  }
}