/**
 * 套路的教师真人示范视频：分片上传、完成、删除、按 Range 读取。
 *
 * 为什么分片：线上 nginx 单请求上限 12MB、Cloudflare 100MB，一段 3 分钟的视频轻松超过。
 * 浏览器按 ≤ 8MB 一片顺序 PUT，服务端追加到 <id>.part；断了就按 409 回报的 received 续传。
 * 全部收完再 POST ?action=complete，校验大小与文件头后 rename 成正式文件并写库。
 *
 * 本路由已从 middleware matcher 排除：中间件会把请求体截在 10MB，且每片都过一遍没有意义。
 *
 * 读取走流式（createReadStream → Web ReadableStream），不把几百 MB 的文件读进内存；
 * 支持单段 Range，<video> 拖动进度条靠它。
 */

import fs from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { assertUser, ForbiddenError } from "@/lib/auth/guards";
import type { SessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  MAX_CHUNK_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_OFFSET_MS,
  MIN_FREE_BYTES,
  baseMime,
  ensureDir,
  fileSize,
  freeBytes,
  isMediaId,
  parseRange,
  partPath,
  readHead,
  removeFile,
  resolveMediaPath,
  routineVideoRelPath,
  routineVideoSrc,
  sniffVideoExt,
  videoExtForMime,
} from "@/lib/media";
import { firstIssue } from "@/lib/pose/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const MB = 1024 * 1024;

/**
 * 同一套路同一时刻只允许一个写操作（PUT / complete）。
 * 应用是单进程部署，进程内锁足够；并发写同一个 .part 只会把文件写乱。
 */
const busy = new Set<string>();

function notFound(error = "套路不存在") {
  return NextResponse.json({ ok: false, error }, { status: 404 });
}

/** 上传 / 删除：教师或管理员，且教师只能动自己录的套路 */
async function loadEditable(id: string): Promise<
  | { session: SessionPayload; routine: { id: string; name: string; videoPath: string | null } }
  | NextResponse
> {
  const session = await assertUser();
  if (session.role !== "TEACHER" && session.role !== "ADMIN") {
    throw new ForbiddenError("仅教师可操作");
  }
  if (!isMediaId(id)) return notFound();

  const routine = await prisma.aerobicRoutine.findUnique({
    where: { id },
    select: { id: true, name: true, createdById: true, videoPath: true },
  });
  if (!routine) return notFound();
  if (session.role !== "ADMIN" && routine.createdById !== session.uid) {
    throw new ForbiddenError("只有录制该套路的教师可以管理示范视频");
  }
  return { session, routine: { id: routine.id, name: routine.name, videoPath: routine.videoPath } };
}

/* ─────────────────────────── PUT 分片 ─────────────────────────── */

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadEditable(id);
    if (loaded instanceof NextResponse) return loaded;

    const offsetRaw = new URL(req.url).searchParams.get("offset") ?? "";
    if (!/^\d{1,10}$/.test(offsetRaw)) return jsonBadRequest("缺少或非法的 offset 参数");
    const offset = Number(offsetRaw);
    if (offset >= MAX_VIDEO_BYTES) {
      return NextResponse.json({ ok: false, error: "视频超过 400MB 上限" }, { status: 413 });
    }

    // 有 Content-Length 就先拦一道，免得白收 8MB 再拒
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared)) {
      if (declared > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB" }, { status: 413 });
      }
      if (offset + declared > MAX_VIDEO_BYTES) {
        return NextResponse.json({ ok: false, error: "视频超过 400MB 上限" }, { status: 413 });
      }
    }

    if (busy.has(id)) {
      const received = (await fileSize(partPath(id))) ?? 0;
      return NextResponse.json(
        { ok: false, error: "该套路正在上传，请稍后再试", received },
        { status: 409 }
      );
    }
    busy.add(id);
    try {
      await ensureDir();
      if ((await freeBytes()) < MIN_FREE_BYTES) {
        return NextResponse.json({ ok: false, error: "服务器磁盘空间不足" }, { status: 507 });
      }

      const part = partPath(id);
      if (offset > 0) {
        const current = (await fileSize(part)) ?? 0;
        if (current !== offset) {
          return NextResponse.json(
            { ok: false, error: "分片偏移不符，请从 received 处续传", received: current },
            { status: 409 }
          );
        }
      }

      let written = 0;
      let overflow: string | null = null;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          written += chunk.length;
          if (written > MAX_CHUNK_BYTES) overflow = "单个分片不能超过 8MB";
          else if (offset + written > MAX_VIDEO_BYTES) overflow = "视频超过 400MB 上限";
          if (overflow) return cb(new Error(overflow));
          cb(null, chunk);
        },
      });
      const source = req.body
        ? Readable.fromWeb(req.body as unknown as NodeWebReadableStream<Uint8Array>)
        : Readable.from([]);

      try {
        await pipeline(source, counter, fs.createWriteStream(part, { flags: offset === 0 ? "w" : "a" }));
      } catch (err) {
        // 半截分片回滚掉，保证 .part 长度永远落在分片边界上，续传才对得上
        await fs.promises.truncate(part, offset).catch(() => {});
        if (overflow) {
          return NextResponse.json({ ok: false, error: overflow, received: offset }, { status: 413 });
        }
        throw err;
      }

      return NextResponse.json({ ok: true, received: offset + written });
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────────────── POST complete ─────────────────────────── */

const completeSchema = z.object({
  mime: z
    .string()
    .trim()
    .min(1)
    .max(120)
    // 之后会原样作为 Content-Type 返回，只放行 MIME 合法字符
    .regex(/^[A-Za-z0-9!#$&^_.+\-/;=, "]+$/, "mime 含非法字符")
    .refine((m) => videoExtForMime(m) !== null, "只支持 video/mp4 或 video/webm"),
  size: z.number().int().positive().max(MAX_VIDEO_BYTES, "视频超过 400MB 上限"),
  offsetMs: z.number().int().min(0).max(MAX_VIDEO_OFFSET_MS),
});

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadEditable(id);
    if (loaded instanceof NextResponse) return loaded;
    const { session, routine } = loaded;

    if (new URL(req.url).searchParams.get("action") !== "complete") {
      return jsonBadRequest("未知操作，应为 ?action=complete");
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = completeSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(firstIssue(parsed.error));
    const { mime, size, offsetMs } = parsed.data;
    const ext = videoExtForMime(mime)!;

    if (busy.has(id)) {
      return NextResponse.json({ ok: false, error: "该套路正在上传，请稍后再试" }, { status: 409 });
    }
    busy.add(id);
    try {
      const part = partPath(id);
      const received = (await fileSize(part)) ?? 0;
      if (received !== size) {
        return NextResponse.json(
          { ok: false, error: `已收 ${received} 字节，与声明的 ${size} 字节不符`, received },
          { status: 409 }
        );
      }
      const sniffed = sniffVideoExt(await readHead(part));
      if (sniffed !== ext) {
        return jsonBadRequest(`文件内容不是 ${baseMime(mime)} 格式`);
      }

      const rel = routineVideoRelPath(id, ext);
      const finalAbs = resolveMediaPath(rel);
      await fs.promises.rename(part, finalAbs);

      const uploadedAt = new Date();
      try {
        await prisma.aerobicRoutine.update({
          where: { id },
          data: {
            videoPath: rel,
            videoMime: mime,
            videoBytes: size,
            videoOffsetMs: offsetMs,
            videoUploadedAt: uploadedAt,
          },
        });
      } catch (err) {
        // 库没写成：新文件若不是旧记录指向的那个，就别留孤儿
        if (routine.videoPath !== rel) await removeFile(finalAbs).catch(() => {});
        throw err;
      }

      // 库已指向新文件，再清旧文件（扩展名变了才会是不同文件）
      if (routine.videoPath && routine.videoPath !== rel) {
        try {
          await removeFile(resolveMediaPath(routine.videoPath));
        } catch (e) {
          console.error("[aerobics video] 旧视频删除失败：", e instanceof Error ? e.message : e);
        }
      }

      await logAudit({
        actorId: session.uid,
        actorName: session.name,
        actorRole: session.role,
        action: "AEROBICS_VIDEO",
        summary: `${routine.videoPath ? "更换" : "上传"}健美操示范视频：${routine.name}（${(size / MB).toFixed(1)}MB）`,
        detail: { op: "upload", routineId: id, mime, bytes: size, offsetMs, replaced: !!routine.videoPath },
      });

      return NextResponse.json({
        ok: true,
        video: { src: routineVideoSrc(id, uploadedAt), mime, bytes: size, offsetMs },
      });
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────────────── DELETE ─────────────────────────── */

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadEditable(id);
    if (loaded instanceof NextResponse) return loaded;
    const { session, routine } = loaded;

    if (busy.has(id)) {
      return NextResponse.json({ ok: false, error: "该套路正在上传，请稍后再试" }, { status: 409 });
    }

    // 先清库再删文件：中途失败最多留一个孤儿文件，不会出现库指向不存在的文件
    await prisma.aerobicRoutine.update({
      where: { id },
      data: { videoPath: null, videoMime: null, videoBytes: null, videoOffsetMs: 0, videoUploadedAt: null },
    });
    if (routine.videoPath) await removeFile(resolveMediaPath(routine.videoPath));
    await removeFile(partPath(id));

    if (!routine.videoPath) return NextResponse.json({ ok: true, alreadyEmpty: true });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "AEROBICS_VIDEO",
      summary: `删除健美操示范视频：${routine.name}`,
      detail: { op: "delete", routineId: id },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────────────── GET / HEAD ─────────────────────────── */

async function serve(req: Request, ctx: Ctx, headOnly: boolean): Promise<Response> {
  try {
    const session = await assertUser();
    const { id } = await ctx.params;
    if (!isMediaId(id)) return notFound();

    const routine = await prisma.aerobicRoutine.findUnique({
      where: { id },
      select: { status: true, videoPath: true, videoMime: true },
    });
    if (!routine) return notFound();
    if (routine.status !== "ACTIVE" && session.role === "STUDENT") return notFound("该套路已停用");
    if (!routine.videoPath || !routine.videoMime) return notFound("该套路没有示范视频");

    const abs = resolveMediaPath(routine.videoPath);
    // 以磁盘实际大小为准，库里的 videoBytes 只做展示
    const size = await fileSize(abs);
    if (size === null) {
      console.error("[aerobics video] 文件丢失：", routine.videoPath);
      return notFound("视频文件不存在");
    }

    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Content-Type": routine.videoMime,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });

    const range = parseRange(req.headers.get("range"), size);
    if (range.kind === "unsatisfiable") {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }

    const start = range.kind === "partial" ? range.start : 0;
    const end = range.kind === "partial" ? range.end : size - 1;
    const length = size === 0 ? 0 : end - start + 1;
    headers.set("Content-Length", String(length));
    if (range.kind === "partial") headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    const status = range.kind === "partial" ? 206 : 200;

    if (headOnly || length === 0) return new Response(null, { status, headers });

    // 客户端中途断开时，Web 流被 cancel，toWeb 会顺带 destroy 文件流，句柄不泄漏
    const stream = Readable.toWeb(fs.createReadStream(abs, { start, end })) as unknown as ReadableStream<Uint8Array>;
    return new Response(stream, { status, headers });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET(req: Request, ctx: Ctx) {
  return serve(req, ctx, false);
}

export async function HEAD(req: Request, ctx: Ctx) {
  return serve(req, ctx, true);
}
