/**
 * 考试模块的权限收口。
 *
 * 沿用现有 guards，不另造一套鉴权：
 *  - 写操作只有 TEACHER；ADMIN 只读，STUDENT 一律拒绝
 *  - 资源（资料/题库）的边界是 teacherId，不是 classId
 *  - 发布到某个班时额外用 assertClassAccess 校验班级归属
 */
import { assertClassAccess, assertUser, ForbiddenError } from "@/lib/auth/guards";
import type { SessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/** 教师写权限。传了 classId 就顺带校验该班确实是这位教师带的 */
export async function requireExamTeacher(classId?: string): Promise<SessionPayload> {
  const session = await assertUser();
  if (session.role !== "TEACHER") {
    throw new ForbiddenError("仅教师可管理考试资料");
  }
  if (classId) await assertClassAccess(session, classId, { write: true });
  return session;
}

/** 只读权限：教师（本班）或 ADMIN（不限班级）；学生走自己的 sid 路径，不用这个 */
export async function requireExamReader(classId?: string): Promise<SessionPayload> {
  const session = await assertUser();
  if (session.role === "STUDENT") {
    throw new ForbiddenError("学生请通过个人页面查看");
  }
  if (classId) await assertClassAccess(session, classId);
  return session;
}

/* ─────────────────── 资源归属校验（边界永远是 teacherId） ─────────────────── */

/** 取自己名下的题库；不存在返回 null，由调用方回 404 */
export async function loadOwnedBank(id: string) {
  const session = await requireExamTeacher();
  const bank = await prisma.questionBank.findFirst({
    where: { id, teacherId: session.uid },
    select: { id: true, title: true, teacherId: true },
  });
  return bank ? { session, bank } : null;
}

/** 批量取自己名下或公共库中已解析成功的文档（含正文），供多资料出题 */
export async function loadOwnedParsedMaterials(ids: string[]) {
  const session = await requireExamTeacher();
  const materials = await prisma.kbDocument.findMany({
    where: {
      id: { in: ids },
      status: "PARSED",
      OR: [{ ownerId: session.uid, scope: "TEACHER_PRIVATE" }, { scope: "PUBLIC" }],
    },
    select: { id: true, fileName: true, textContent: true, charCount: true, ownerId: true },
  });
  return { session, materials: materials.filter((m) => !!m.textContent) };
}

/** 取自己名下的题目（经题库反查归属） */
export async function loadOwnedQuestion(id: string) {
  const session = await requireExamTeacher();
  const question = await prisma.question.findFirst({
    where: { id, bank: { teacherId: session.uid } },
    select: {
      id: true,
      bankId: true,
      type: true,
      status: true,
      stem: true,
    },
  });
  return question ? { session, question } : null;
}
