/**
 * 共享知识库混合检索（pgvector 余弦相似度 + 关键词 ILIKE + RRF 融合）。
 *
 * 严格按角色隔离可见范围：
 *  - ADMIN：仅可检索 PUBLIC（绝不可读教师私有文档）
 *  - TEACHER：可检索 PUBLIC + 本人名下 TEACHER_PRIVATE
 *  - STUDENT：可检索 PUBLIC + 本班已通过 KbClassGrant 授权的教师私有文档
 */
import { Prisma } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { embedTexts, embeddingConfig, toVectorLiteral } from "./embedding";

export interface KnowledgeHit {
  chunkId: string;
  documentId: string;
  fileName: string;
  scope: "PUBLIC" | "TEACHER_PRIVATE";
  section: string | null;
  content: string;
  score: number;
  matchType: "hybrid" | "vector" | "keyword";
}

export interface RankedChunk {
  chunkId: string;
  documentId: string;
  fileName: string;
  scope: "PUBLIC" | "TEACHER_PRIVATE";
  section: string | null;
  content: string;
}

/** RRF（Reciprocal Rank Fusion）合并向量与关键词两路排序结果 */
export function rrfFuse(
  vectorHits: RankedChunk[],
  keywordHits: RankedChunk[],
  limit = 6,
  k = 60
): KnowledgeHit[] {
  const map = new Map<
    string,
    RankedChunk & { score: number; inVector: boolean; inKeyword: boolean }
  >();

  vectorHits.forEach((item, idx) => {
    const add = 1 / (k + idx + 1);
    const cur = map.get(item.chunkId);
    if (cur) {
      cur.score += add;
      cur.inVector = true;
    } else {
      map.set(item.chunkId, { ...item, score: add, inVector: true, inKeyword: false });
    }
  });

  keywordHits.forEach((item, idx) => {
    const add = 1 / (k + idx + 1);
    const cur = map.get(item.chunkId);
    if (cur) {
      cur.score += add;
      cur.inKeyword = true;
    } else {
      map.set(item.chunkId, { ...item, score: add, inVector: false, inKeyword: true });
    }
  });

  return [...map.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => ({
      chunkId: x.chunkId,
      documentId: x.documentId,
      fileName: x.fileName,
      scope: x.scope,
      section: x.section,
      content: x.content,
      score: Math.round(x.score * 10000) / 10000,
      matchType: x.inVector && x.inKeyword ? "hybrid" : x.inVector ? "vector" : "keyword",
    }));
}

/** 从中英文混合查询里提取用于 ILIKE 的关键词与双字词（bi-gram） */
export function extractSearchTerms(query: string): string[] {
  const cleaned = query.trim().replace(/[%_\\]/g, "");
  if (!cleaned) return [];
  const terms: string[] = [];
  const seen = new Set<string>();
  const add = (t: string) => {
    const s = t.trim();
    if (s.length < 2 || seen.has(s)) return;
    seen.add(s);
    terms.push(s);
  };

  // 先提取英文/数字词组与中文连续词段
  const tokens = cleaned.match(/[A-Za-z0-9.+-]{2,}|[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const tok of tokens) {
    if (/^[A-Za-z0-9.+-]+$/.test(tok)) {
      add(tok);
    } else if (tok.length <= 6) {
      add(tok);
    } else {
      // 长中文片段补充滑动双字词，提升部分匹配命中率
      for (let i = 0; i + 2 <= tok.length && terms.length < 12; i += 2) {
        add(tok.slice(i, i + 2));
      }
      if (tok.length >= 2) add(tok.slice(-2));
    }
    if (terms.length >= 12) break;
  }
  if (terms.length === 0 && cleaned.length >= 1) terms.push(cleaned.slice(0, 12));
  return terms.slice(0, 12);
}

async function resolveScopeFilter(
  session: SessionPayload,
  documentIds?: string[]
): Promise<Prisma.Sql> {
  const docFilter =
    documentIds && documentIds.length > 0
      ? Prisma.sql`AND d."id" IN (${Prisma.join(documentIds)})`
      : Prisma.empty;

  if (session.role === "ADMIN") {
    return Prisma.sql`d."status" = 'PARSED' AND d."scope" = 'PUBLIC' ${docFilter}`;
  }
  if (session.role === "TEACHER") {
    return Prisma.sql`d."status" = 'PARSED' AND (d."scope" = 'PUBLIC' OR (d."scope" = 'TEACHER_PRIVATE' AND d."ownerId" = ${session.uid})) ${docFilter}`;
  }

  // STUDENT：仅 PUBLIC + 本班授权
  let classId = "__none__";
  if (session.sid) {
    const stu = await prisma.student.findUnique({
      where: { id: session.sid },
      select: { classId: true, status: true },
    });
    if (stu?.status === "ACTIVE") classId = stu.classId;
  }
  return Prisma.sql`d."status" = 'PARSED' AND (
    d."scope" = 'PUBLIC'
    OR (
      d."scope" = 'TEACHER_PRIVATE'
      AND EXISTS (
        SELECT 1 FROM "KbClassGrant" g
        WHERE g."documentId" = d."id" AND g."classId" = ${classId}
      )
    )
  ) ${docFilter}`;
}

export async function searchKnowledge(
  session: SessionPayload,
  query: string,
  opts: { limit?: number; documentIds?: string[] } = {}
): Promise<KnowledgeHit[]> {
  const q = query.trim();
  if (!q) return [];
  const limit = Math.max(1, Math.min(20, opts.limit ?? 6));
  const scopeSql = await resolveScopeFilter(session, opts.documentIds);

  let vectorHits: RankedChunk[] = [];
  const cfg = embeddingConfig();
  if (cfg.enabled) {
    try {
      const { vectors } = await embedTexts([q]);
      const vecLit = toVectorLiteral(vectors[0]!, cfg.dim);
      const rows = await prisma.$queryRaw<
        Array<{
          chunkId: string;
          documentId: string;
          fileName: string;
          scope: "PUBLIC" | "TEACHER_PRIVATE";
          section: string | null;
          content: string;
        }>
      >(Prisma.sql`
        SELECT
          c."id" AS "chunkId",
          c."documentId" AS "documentId",
          d."fileName" AS "fileName",
          d."scope"::text AS "scope",
          c."section" AS "section",
          c."content" AS "content"
        FROM "KbChunk" c
        INNER JOIN "KbDocument" d ON d."id" = c."documentId"
        WHERE c."embedding" IS NOT NULL AND ${scopeSql}
        ORDER BY c."embedding" <=> ${vecLit}::vector ASC
        LIMIT 12
      `);
      vectorHits = rows;
    } catch (e) {
      console.warn(
        "[kb search] 向量检索失败，降级为关键词检索：",
        e instanceof Error ? e.message : e
      );
    }
  }

  let keywordHits: RankedChunk[] = [];
  const terms = extractSearchTerms(q);
  if (terms.length > 0) {
    const likeConds = terms.map(
      (t) => Prisma.sql`(c."content" ILIKE ${"%" + t + "%"} OR d."fileName" ILIKE ${"%" + t + "%"})`
    );
    const scoreExpr = Prisma.join(
      terms.map(
        (t) => Prisma.sql`CASE WHEN c."content" ILIKE ${"%" + t + "%"} THEN 2 WHEN d."fileName" ILIKE ${"%" + t + "%"} THEN 1 ELSE 0 END`
      ),
      " + "
    );
    const whereLikes = Prisma.join(likeConds, " OR ");

    keywordHits = await prisma.$queryRaw<
      Array<{
        chunkId: string;
        documentId: string;
        fileName: string;
        scope: "PUBLIC" | "TEACHER_PRIVATE";
        section: string | null;
        content: string;
      }>
    >(Prisma.sql`
      SELECT
        c."id" AS "chunkId",
        c."documentId" AS "documentId",
        d."fileName" AS "fileName",
        d."scope"::text AS "scope",
        c."section" AS "section",
        c."content" AS "content"
      FROM "KbChunk" c
      INNER JOIN "KbDocument" d ON d."id" = c."documentId"
      WHERE (${whereLikes}) AND ${scopeSql}
      ORDER BY (${scoreExpr}) DESC, c."chunkIndex" ASC
      LIMIT 12
    `);
  }

  return rrfFuse(vectorHits, keywordHits, limit);
}
