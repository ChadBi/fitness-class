/**
 * 共享知识库文档：创建上传任务 / 按角色列出可见文档。
 *  - ADMIN：上传 PUBLIC 文档，并可查看/管理全部 PUBLIC + TEACHER_PRIVATE 文档
 *  - TEACHER：创建与管理本人 TEACHER_PRIVATE 文档（可同时浏览 PUBLIC 公共库）
 *  - STUDENT：只读检索（PUBLIC + 本班授权文档）
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { requireKbManager } from "@/lib/kb/access";
import { KB_MIME_BY_EXT, MAX_KB_BYTES, kbExtOf } from "@/lib/kb/types";
import { kbDocumentRelPath, kbPartPath, removeFile } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().positive().max(MAX_KB_BYTES, "单个文档不能超过 50MB"),
});

export async function POST(req: Request) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    }
    const { fileName, size } = parsed.data;
    const ext = kbExtOf(fileName);
    if (!ext) return jsonBadRequest("只支持 PDF / DOCX / XLSX / CSV / TXT / MD");

    const session = await requireKbManager();
    const scope = session.role === "ADMIN" ? "PUBLIC" : "TEACHER_PRIVATE";
    const id = crypto.randomBytes(16).toString("hex");
    const relPath = kbDocumentRelPath(id, ext);

    await removeFile(kbPartPath(id));

    const document = await prisma.kbDocument.create({
      data: {
        id,
        scope,
        ownerId: session.uid,
        fileName,
        mime: KB_MIME_BY_EXT[ext],
        sizeBytes: size,
        relPath,
        status: "UPLOADING",
      },
      select: {
        id: true,
        scope: true,
        fileName: true,
        mime: true,
        sizeBytes: true,
        status: true,
        indexStatus: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ ok: true, id, ext, document });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET() {
  try {
    const session = await assertUser();

    let where: Prisma.KbDocumentWhereInput;
    if (session.role === "ADMIN") {
      where = {};
    } else if (session.role === "TEACHER") {
      where = { OR: [{ scope: "PUBLIC" }, { scope: "TEACHER_PRIVATE", ownerId: session.uid }] };
    } else {
      const stu = session.sid
        ? await prisma.student.findUnique({
            where: { id: session.sid },
            select: { classId: true, status: true },
          })
        : null;
      const classId = stu?.status === "ACTIVE" ? stu.classId : "__none__";
      where = {
        status: "PARSED",
        OR: [
          { scope: "PUBLIC" },
          { scope: "TEACHER_PRIVATE", classGrants: { some: { classId } } },
        ],
      };
    }

    const items = await prisma.kbDocument.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        scope: true,
        fileName: true,
        mime: true,
        sizeBytes: true,
        charCount: true,
        status: true,
        parseError: true,
        indexStatus: true,
        chunkCount: true,
        indexError: true,
        embeddingModel: true,
        relPath: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return jsonError(err);
  }
}
