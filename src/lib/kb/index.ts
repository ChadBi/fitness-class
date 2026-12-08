/**
 * 知识库文档切片与向量索引管线。
 * 文档解析成功后自动触发：切块落库 →（若已配置 Embedding Key）分批向量化写入 pgvector。
 * 向量化失败时降级保留文本切片，保证关键词检索依然可用。
 */
import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { chunkForRag } from "./chunk";
import { embedTexts, embeddingConfig, toVectorLiteral } from "./embedding";

export interface IndexResult {
  ok: boolean;
  chunkCount: number;
  vectorized: boolean;
  warning?: string;
}

export async function indexKbDocument(documentId: string): Promise<IndexResult> {
  const doc = await prisma.kbDocument.findUnique({
    where: { id: documentId },
    select: { id: true, status: true, textContent: true },
  });
  if (!doc || doc.status !== "PARSED" || !doc.textContent) {
    return { ok: false, chunkCount: 0, vectorized: false, warning: "文档未解析或内容为空" };
  }

  await prisma.kbDocument.update({
    where: { id: documentId },
    data: { indexStatus: "INDEXING", indexError: null },
  });

  try {
    const chunks = chunkForRag(doc.textContent);
    const rows = chunks.map((c) => ({
      id: crypto.randomUUID(),
      documentId,
      chunkIndex: c.index,
      section: c.section,
      content: c.content,
      charCount: c.charCount,
    }));

    await prisma.$transaction([
      prisma.kbChunk.deleteMany({ where: { documentId } }),
      ...(rows.length > 0 ? [prisma.kbChunk.createMany({ data: rows })] : []),
    ]);

    const cfg = embeddingConfig();
    let vectorized = false;
    let usedModel: string | null = null;
    let indexError: string | null = null;

    if (cfg.enabled && rows.length > 0) {
      try {
        const inputs = rows.map((r) => (r.section ? `${r.section}\n${r.content}` : r.content));
        const { vectors, model } = await embedTexts(inputs);
        usedModel = model;
        // 逐批更新 pgvector 列，避免单条事务过大
        const WRITE_BATCH = 20;
        for (let i = 0; i < rows.length; i += WRITE_BATCH) {
          const slice = rows.slice(i, i + WRITE_BATCH);
          await Promise.all(
            slice.map((r, j) => {
              const vecLit = toVectorLiteral(vectors[i + j]!, cfg.dim);
              return prisma.$executeRaw`UPDATE "KbChunk" SET "embedding" = ${vecLit}::vector WHERE "id" = ${r.id}`;
            })
          );
        }
        vectorized = true;
      } catch (e) {
        const msg = e instanceof Error ? e.message.slice(0, 180) : "向量化失败";
        console.warn(`[kb] 文档 ${documentId} 向量化失败（降级保留关键词检索）：${msg}`);
        indexError = `向量化失败（已降级关键词检索）：${msg}`;
      }
    }

    await prisma.kbDocument.update({
      where: { id: documentId },
      data: {
        indexStatus: "READY",
        chunkCount: rows.length,
        embeddingModel: usedModel,
        indexError,
      },
    });

    return {
      ok: true,
      chunkCount: rows.length,
      vectorized,
      ...(indexError ? { warning: indexError } : {}),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 200) : "索引构建失败";
    await prisma.kbDocument.update({
      where: { id: documentId },
      data: { indexStatus: "FAILED", indexError: msg },
    });
    return { ok: false, chunkCount: 0, vectorized: false, warning: msg };
  }
}
