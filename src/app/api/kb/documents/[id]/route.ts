/**
 * 单个知识库文档：分片写入 / 完成并解析索引 / 重试解析 / 重建向量索引 / 删除。
 * 本路由已从 middleware matcher 排除，鉴权在 handler 内完成。
 */
import fs from "node:fs";
import { NextResponse } from "next/server";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { indexKbDocument } from "@/lib/kb";
import { loadManageableDoc } from "@/lib/kb/access";
import { parseKbFile, validateKbHead, type ParsedKbDocument } from "@/lib/kb/parse";
import { isKbId, kbExtOf } from "@/lib/kb/types";
import {
  MAX_CHUNK_BYTES,
  MIN_FREE_BYTES,
  ensureDir,
  fileSize,
  freeBytes,
  kbDocumentPath,
  kbDocumentsDir,
  kbPartPath,
  readHead,
  removeFile,
  resolveMediaPath,
} from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const busy = new Set<string>();

function notFound() {
  return NextResponse.json({ ok: false, error: "文档不存在或无权限" }, { status: 404 });
}

async function finalize(
  doc: { id: string; fileName: string; scope: string; relPath: string | null },
  originalAbs: string,
  ext: NonNullable<ReturnType<typeof kbExtOf>>,
  actor: { uid: string; name: string; role: string },
  action: string
) {
  let parsed: ParsedKbDocument | null = null;
  let parseError: string | null = null;
  try {
    parsed = await parseKbFile(originalAbs, ext);
  } catch (e) {
    parseError = e instanceof Error ? e.message.slice(0, 300) : "解析失败";
  }

  // 仅清理分片暂存文件；保留解析后的源文件以便在线预览与下载
  if (parsed) {
    await removeFile(kbPartPath(doc.id));
  }

  await prisma.kbDocument.update({
    where: { id: doc.id },
    data: {
      status: parsed ? "PARSED" : "FAILED",
      textContent: parsed?.text ?? null,
      charCount: parsed?.charCount ?? 0,
      parseError,
      relPath: doc.relPath,
    },
  });

  if (parsed) {
    await indexKbDocument(doc.id);
  }

  const updated = await prisma.kbDocument.findUniqueOrThrow({
    where: { id: doc.id },
    select: {
      id: true,
      scope: true,
      fileName: true,
      status: true,
      charCount: true,
      parseError: true,
      indexStatus: true,
      chunkCount: true,
      indexError: true,
      embeddingModel: true,
    },
  });

  await logAudit({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    summary: `${action === "KB_DOC_UPLOAD" ? "上传" : "重新解析"}知识库文档（${doc.scope === "PUBLIC" ? "公共" : "私有"}）：${doc.fileName}`,
    detail: { documentId: doc.id, charCount: parsed?.charCount ?? 0, chunkCount: updated.chunkCount, parseError },
  });

  return NextResponse.json({ ok: true, document: updated });
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isKbId(id)) return notFound();
    const loaded = await loadManageableDoc(id);
    if (!loaded) return notFound();
    const { doc } = loaded;
    if (doc.status !== "UPLOADING") return jsonBadRequest("该文档已完成上传");

    const offsetRaw = new URL(req.url).searchParams.get("offset") ?? "";
    if (!/^\d{1,10}$/.test(offsetRaw)) return jsonBadRequest("缺少或非法的 offset 参数");
    const offset = Number(offsetRaw);
    if (offset >= doc.sizeBytes) {
      return NextResponse.json({ ok: false, error: "偏移超过文件大小" }, { status: 413 });
    }

    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared)) {
      if (declared > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB" }, { status: 413 });
      }
      if (offset + declared > doc.sizeBytes) {
        return NextResponse.json({ ok: false, error: "分片超出声明的文件大小" }, { status: 413 });
      }
    }

    if (busy.has(id)) {
      const received = (await fileSize(kbPartPath(id))) ?? 0;
      return NextResponse.json(
        { ok: false, error: "该文档正在上传，请稍后再试", received },
        { status: 409 }
      );
    }
    busy.add(id);
    try {
      await ensureDir(kbDocumentsDir());
      if ((await freeBytes()) < MIN_FREE_BYTES) {
        return NextResponse.json({ ok: false, error: "服务器磁盘空间不足" }, { status: 507 });
      }

      const part = kbPartPath(id);
      const current = (await fileSize(part)) ?? 0;
      if (current !== offset) {
        return NextResponse.json(
          { ok: false, error: "分片偏移不符，请从 received 处续传", received: current },
          { status: 409 }
        );
      }

      const data = Buffer.from(await req.arrayBuffer());
      if (data.length > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB", received: current }, { status: 413 });
      }
      if (offset + data.length > doc.sizeBytes) {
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

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isKbId(id)) return notFound();
    const action = new URL(req.url).searchParams.get("action");
    if (action !== "complete" && action !== "retry" && action !== "reindex") {
      return jsonBadRequest("未知操作，应为 ?action=complete、retry 或 reindex");
    }

    const loaded = await loadManageableDoc(id);
    if (!loaded) return notFound();
    const { session, doc } = loaded;

    if (action === "reindex") {
      if (doc.status !== "PARSED") return jsonBadRequest("只有已解析成功的文档可以重建索引");
      const res = await indexKbDocument(id);
      const updated = await prisma.kbDocument.findUnique({
        where: { id },
        select: {
          id: true,
          indexStatus: true,
          chunkCount: true,
          indexError: true,
          embeddingModel: true,
        },
      });
      return NextResponse.json({ ok: res.ok, result: res, document: updated });
    }

    if (action === "retry" && doc.status !== "FAILED") {
      return jsonBadRequest("只有解析失败的文档可以重新解析");
    }
    if (action === "complete" && doc.status !== "UPLOADING") {
      return jsonBadRequest("该文档已完成上传");
    }

    const ext = kbExtOf(doc.fileName);
    if (!ext) return jsonBadRequest("文档类型不合法");

    if (busy.has(id)) {
      return NextResponse.json({ ok: false, error: "该文档正在处理，请稍后再试" }, { status: 409 });
    }
    busy.add(id);
    try {
      let originalAbs: string;
      if (action === "complete") {
        const part = kbPartPath(id);
        const received = (await fileSize(part)) ?? 0;
        if (received !== doc.sizeBytes) {
          return NextResponse.json(
            { ok: false, error: `已收 ${received} 字节，与声明的 ${doc.sizeBytes} 字节不符`, received },
            { status: 409 }
          );
        }
        if (!validateKbHead(await readHead(part), ext)) {
          await removeFile(part);
          await prisma.kbDocument.update({
            where: { id },
            data: { status: "FAILED", parseError: "文件头与扩展名不符", relPath: null },
          });
          return jsonBadRequest("文件内容与扩展名不符");
        }
        await ensureDir(kbDocumentsDir());
        originalAbs = kbDocumentPath(id, ext);
        await fs.promises.rename(part, originalAbs);
      } else {
        if (!doc.relPath) return jsonBadRequest("原始文件已不存在，请重新上传");
        originalAbs = resolveMediaPath(doc.relPath);
        if ((await fileSize(originalAbs)) === null) {
          return jsonBadRequest("原始文件已丢失，请重新上传");
        }
      }

      return await finalize(
        { id, fileName: doc.fileName, scope: doc.scope, relPath: doc.relPath },
        originalAbs,
        ext,
        session,
        action === "retry" ? "KB_DOC_REPARSE" : "KB_DOC_UPLOAD"
      );
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isKbId(id)) return notFound();
    const loaded = await loadManageableDoc(id);
    if (!loaded) return notFound();
    const { session, doc } = loaded;

    if (doc.relPath) await removeFile(resolveMediaPath(doc.relPath));
    await removeFile(kbPartPath(id));
    await prisma.kbDocument.delete({ where: { id } });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "KB_DOC_DELETE",
      summary: `删除知识库文档：${doc.fileName}`,
      detail: { documentId: id, scope: doc.scope },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
