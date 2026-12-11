/**
 * 考试模块的权限收口。
 *
 * 沿用现有 guards，不另造一套鉴权：
 *  - TEACHER 可管理本人资源；ADMIN 为超级管理员，可管理全部资源；STUDENT 拒绝
 *  - 普通教师的资源边界是 teacherId，不是 classId；ADMIN 不受该限制
 *  - 发布到某个班时额外用 assertClassAccess 校验班级访问权限
 */
import { assertClassAccess, assertUser, ForbiddenError } from "@/lib/auth/guards";
import type { SessionPayload } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/** 教学写权限。普通教师限本人班级；传 classId 时校验归属，管理员直接放行。 */
export async function requireExamTeacher(classId?: string): Promise<SessionPayload> {
  const session = await assertUser();
  if (session.role !== "TEACHER" && session.role !== "ADMIN") {
    throw new ForbiddenError("仅教师或管理员可管理考试资料");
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

/** 取可管理的题库；普通教师限本人，管理员不限归属。 */
export async function loadOwnedBank(id: string) {
  const session = await requireExamTeacher();
  const bank = await prisma.questionBank.findFirst({
    where: { id, ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }) },
    select: { id: true, title: true, teacherId: true },
  });
  return bank ? { session, bank } : null;
}

/** 批量取可用于出题的已解析文档；管理员可读取全部，教师限本人私有 + 公共。 */
export async function loadOwnedParsedMaterials(ids: string[]) {
  const session = await requireExamTeacher();
  const materials = await prisma.kbDocument.findMany({
    where: {
      id: { in: ids },
      status: "PARSED",
      ...(session.role === "ADMIN"
        ? {}
        : { OR: [{ ownerId: session.uid, scope: "TEACHER_PRIVATE" as const }, { scope: "PUBLIC" as const }] }),
    },
    select: { id: true, fileName: true, textContent: true, charCount: true, ownerId: true },
  });
  return { session, materials: materials.filter((m) => !!m.textContent) };
}

/** 取可管理的题目（经题库反查归属）。 */
export async function loadOwnedQuestion(id: string) {
  const session = await requireExamTeacher();
  const question = await prisma.question.findFirst({
    where: {
      id,
      bank: session.role === "ADMIN" ? undefined : { teacherId: session.uid },
    },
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
