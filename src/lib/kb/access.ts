/**
 * 知识库文档管理权限收口：
 *  - ADMIN：可管理全部 PUBLIC + TEACHER_PRIVATE 文档
 *  - TEACHER：仅可管理自己名下的 TEACHER_PRIVATE 文档
 *  - STUDENT：不可管理任何知识库文档
 */
import { assertUser, ForbiddenError } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export async function requireKbManager() {
  const session = await assertUser();
  if (session.role !== "ADMIN" && session.role !== "TEACHER") {
    throw new ForbiddenError("仅管理员或教师可管理知识库文档");
  }
  return session;
}

export async function loadManageableDoc(id: string) {
  const session = await requireKbManager();
  const doc = await prisma.kbDocument.findFirst({
    where:
      session.role === "ADMIN"
        ? { id }
        : { id, scope: "TEACHER_PRIVATE", ownerId: session.uid },
    select: {
      id: true,
      scope: true,
      ownerId: true,
      fileName: true,
      sizeBytes: true,
      relPath: true,
      status: true,
      indexStatus: true,
    },
  });
  return doc ? { session, doc } : null;
}

/**
 * 知识库文档读取与预览权限收口：
 *  - ADMIN：可读全部 PUBLIC + TEACHER_PRIVATE
 *  - TEACHER：可读 PUBLIC + 本人名下 TEACHER_PRIVATE
 *  - STUDENT：仅可读已解析的 PUBLIC + 本班已授权 TEACHER_PRIVATE
 */
export async function loadReadableDoc(id: string) {
  const session = await assertUser();

  let where: Prisma.KbDocumentWhereInput;
  if (session.role === "ADMIN") {
    where = { id };
  } else if (session.role === "TEACHER") {
    where = {
      id,
      OR: [{ scope: "PUBLIC" }, { scope: "TEACHER_PRIVATE", ownerId: session.uid }],
    };
  } else {
    const stu = session.sid
      ? await prisma.student.findUnique({
          where: { id: session.sid },
          select: { classId: true, status: true },
        })
      : null;
    if (!stu || stu.status !== "ACTIVE") return null;
    where = {
      id,
      status: "PARSED",
      OR: [
        { scope: "PUBLIC" },
        { scope: "TEACHER_PRIVATE", classGrants: { some: { classId: stu.classId } } },
      ],
    };
  }

  const doc = await prisma.kbDocument.findFirst({
    where,
    select: {
      id: true,
      scope: true,
      ownerId: true,
      fileName: true,
      mime: true,
      sizeBytes: true,
      relPath: true,
      textContent: true,
      charCount: true,
      status: true,
      parseError: true,
      indexStatus: true,
      chunkCount: true,
      embeddingModel: true,
      createdAt: true,
    },
  });
  return doc ? { session, doc } : null;
}
