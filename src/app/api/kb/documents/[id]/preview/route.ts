/**
 * 知识库文档综合预览接口：一次性返回源文件预览数据 + 解析后文本 + RAG 切片列表。
 */
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { prisma } from "@/lib/db";
import { loadReadableDoc } from "@/lib/kb/access";
import { MAX_PREVIEW_CHARS, buildSourcePreview } from "@/lib/kb/preview";
import { isKbId, kbExtOf } from "@/lib/kb/types";
import { fileSize, resolveMediaPath } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isKbId(id)) {
      return NextResponse.json({ ok: false, error: "文档不存在或无权限" }, { status: 404 });
    }

    const loaded = await loadReadableDoc(id);
    if (!loaded) {
      return NextResponse.json({ ok: false, error: "文档不存在或无权限" }, { status: 404 });
    }
    const { doc } = loaded;
    const ext = kbExtOf(doc.fileName);

    let originalAbs: string | null = null;
    if (doc.relPath) {
      const candidate = resolveMediaPath(doc.relPath);
      if ((await fileSize(candidate)) !== null) {
        originalAbs = candidate;
      }
    }

    const [sourcePreview, chunks] = await Promise.all([
      buildSourcePreview(doc.id, originalAbs, ext),
      prisma.kbChunk.findMany({
        where: { documentId: doc.id },
        orderBy: { chunkIndex: "asc" },
        take: 200,
        select: {
          id: true,
          chunkIndex: true,
          section: true,
          content: true,
          charCount: true,
        },
      }),
    ]);

    const rawParsed = doc.textContent ?? "";
    const textTruncated = rawParsed.length > MAX_PREVIEW_CHARS;
    const parsedText = textTruncated ? rawParsed.slice(0, MAX_PREVIEW_CHARS) : rawParsed;

    return NextResponse.json({
      ok: true,
      document: {
        id: doc.id,
        scope: doc.scope,
        fileName: doc.fileName,
        ext,
        sizeBytes: doc.sizeBytes,
        charCount: doc.charCount,
        status: doc.status,
        parseError: doc.parseError,
        indexStatus: doc.indexStatus,
        chunkCount: doc.chunkCount,
        embeddingModel: doc.embeddingModel,
        hasOriginal: originalAbs !== null,
      },
      sourcePreview,
      parsedText,
      textTruncated,
      chunks,
    });
  } catch (err) {
    return jsonError(err);
  }
}
