/**
 * 单个资料：分片写入 / 完成并解析 / 删除。
 *
 * 分片每片 ≤8MB（nginx 12M 上限），先追加到 <id>.part，complete 时校验大小与
 * 文件头再 rename 成正式文件，最后解析成纯文本写回 ExamMaterial.textContent。
 *
 * 本路由必须从 middleware matcher 排除：中间件会把请求体截在 10MB，
 * 而且每片都过一遍毫无意义。鉴权在 handler 内用 requireExamTeacher 完成。
 */
import fs from "node:fs";
import { NextResponse } from "next/server";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { requireExamTeacher } from "@/lib/exam/access";
import { parseMaterial, validateMaterialHead, type ParsedMaterial } from "@/lib/exam/parse";
import { isMaterialId, materialExtOf } from "@/lib/exam/types";
import { prisma } from "@/lib/db";
import {
  MAX_CHUNK_BYTES,
  MIN_FREE_BYTES,
  ensureDir,
  examMaterialPath,
  examMaterialsDir,
  examPartPath,
  fileSize,
  freeBytes,
  readHead,
  removeFile,
  resolveMediaPath,
} from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 单进程部署，进程内锁足够；并发写同一个 .part 会把文件写乱 */
const busy = new Set<string>();

function notFound() {
  return NextResponse.json({ ok: false, error: "资料不存在" }, { status: 404 });
}

async function loadOwned(id: string) {
  const session = await requireExamTeacher();
  if (!isMaterialId(id)) return null;
  const material = await prisma.examMaterial.findFirst({
    where: { id, teacherId: session.uid },
    select: {
      id: true,
      fileName: true,
      sizeBytes: true,
      relPath: true,
      status: true,
      classId: true,
    },
  });
  return material ? { session, material } : null;
}

/* ─────────────────────────── PUT 分片 ─────────────────────────── */

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { material } = loaded;
    if (material.status !== "UPLOADING") return jsonBadRequest("该资料已完成上传");

    const offsetRaw = new URL(req.url).searchParams.get("offset") ?? "";
    if (!/^\d{1,10}$/.test(offsetRaw)) return jsonBadRequest("缺少或非法的 offset 参数");
    const offset = Number(offsetRaw);
    if (offset >= material.sizeBytes) {
      return NextResponse.json({ ok: false, error: "偏移超过文件大小" }, { status: 413 });
    }

    // 有 Content-Length 就先拦一道，免得白收 8MB 再拒
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared)) {
      if (declared > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB" }, { status: 413 });
      }
      if (offset + declared > material.sizeBytes) {
        return NextResponse.json({ ok: false, error: "分片超出声明的文件大小" }, { status: 413 });
      }
    }

    if (busy.has(id)) {
      const received = (await fileSize(examPartPath(id))) ?? 0;
      return NextResponse.json(
        { ok: false, error: "该资料正在上传，请稍后再试", received },
        { status: 409 }
      );
    }
    busy.add(id);
    try {
      await ensureDir(examMaterialsDir());
      if ((await freeBytes()) < MIN_FREE_BYTES) {
        return NextResponse.json({ ok: false, error: "服务器磁盘空间不足" }, { status: 507 });
      }

      const part = examPartPath(id);
      const current = (await fileSize(part)) ?? 0;
      if (current !== offset) {
        return NextResponse.json(
          { ok: false, error: "分片偏移不符，请从 received 处续传", received: current },
          { status: 409 }
        );
      }

      // 资料上传是教师端低频操作，8MB 进内存比引一套流式 pipeline 简单得多
      const data = Buffer.from(await req.arrayBuffer());
      if (data.length > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB", received: current }, { status: 413 });
      }
      if (offset + data.length > material.sizeBytes) {
        return NextResponse.json({ ok: false, error: "分片超出声明的文件大小", received: current }, { status: 413 });
      }

      if (offset === 0) await fs.promises.writeFile(part, data);
      else await fs.promises.appendFile(part, data);

      return NextResponse.json({ ok: true, received: offset + data.length });
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────────── POST complete ─────────────────────── */

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (new URL(req.url).searchParams.get("action") !== "complete") {
      return jsonBadRequest("未知操作，应为 ?action=complete");
    }
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { session, material } = loaded;
    if (material.status !== "UPLOADING") return jsonBadRequest("该资料已完成上传");

    const ext = materialExtOf(material.fileName);
    if (!ext) return jsonBadRequest("资料类型不合法");

    if (busy.has(id)) {
      return NextResponse.json({ ok: false, error: "该资料正在上传，请稍后再试" }, { status: 409 });
    }
    busy.add(id);
    try {
      const part = examPartPath(id);
      const received = (await fileSize(part)) ?? 0;
      if (received !== material.sizeBytes) {
        return NextResponse.json(
          { ok: false, error: `已收 ${received} 字节，与声明的 ${material.sizeBytes} 字节不符`, received },
          { status: 409 }
        );
      }

      if (!validateMaterialHead(await readHead(part), ext)) {
        await removeFile(part);
        await prisma.examMaterial.update({
          where: { id },
          data: { status: "FAILED", parseError: "文件头与扩展名不符" },
        });
        return jsonBadRequest("文件内容与扩展名不符");
      }

      await ensureDir(examMaterialsDir());
      const finalAbs = examMaterialPath(id, ext);
      await fs.promises.rename(part, finalAbs);

      let parsed: ParsedMaterial | null = null;
      let parseError: string | null = null;
      try {
        parsed = await parseMaterial(finalAbs, ext);
      } catch (e) {
        parseError = e instanceof Error ? e.message.slice(0, 300) : "解析失败";
      }

      const updated = await prisma.examMaterial.update({
        where: { id },
        data: {
          status: parsed ? "PARSED" : "FAILED",
          textContent: parsed?.text ?? null,
          charCount: parsed?.charCount ?? 0,
          parseError,
        },
        select: {
          id: true,
          fileName: true,
          status: true,
          charCount: true,
          parseError: true,
        },
      });

      await logAudit({
        actorId: session.uid,
        actorName: session.name,
        actorRole: session.role,
        action: "EXAM_MATERIAL_UPLOAD",
        summary: `上传考试资料：${material.fileName}`,
        classId: material.classId,
        detail: { materialId: id, sizeBytes: material.sizeBytes, charCount: parsed?.charCount ?? 0, parseError },
      });

      return NextResponse.json({ ok: true, material: updated, truncated: parsed?.truncated ?? false });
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
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { session, material } = loaded;

    // 库里只记相对路径；题库引用它时是 onDelete SetNull，不会连带删题目
    await removeFile(resolveMediaPath(material.relPath));
    await removeFile(examPartPath(id));
    await prisma.examMaterial.delete({ where: { id } });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_MATERIAL_DELETE",
      summary: `删除考试资料：${material.fileName}`,
      classId: material.classId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
