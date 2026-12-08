import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { readSession, type SessionPayload } from "./session";

export class ForbiddenError extends Error {
  status = 403 as const;
  constructor(msg = "无权访问") {
    super(msg);
    this.name = "ForbiddenError";
  }
}

export class UnauthorizedError extends Error {
  status = 401 as const;
  constructor(msg = "未登录") {
    super(msg);
    this.name = "UnauthorizedError";
  }
}

/* ─────────────────────────── 页面用（重定向） ─────────────────────────── */

/**
 * 这些函数用 React cache 包了一层：
 * layout 与页面都会调一次，同一请求内只解一次 JWT、只查一次班级归属。
 */
export const requireUserPage = cache(async (): Promise<SessionPayload> => {
  const s = await readSession();
  if (!s) redirect("/login");

  /**
   * 光解 JWT 不够：令牌有效期内，账号可能已被删除或被管理员停用。
   * 不查库的话「停用」只是摆设——对方刷新页面照样能用，直到令牌过期。
   * 这里查一次主键，代价可忽略（cache 保证每请求只查一次）。
   */
  const user = await prisma.user.findUnique({
    where: { id: s.uid },
    select: { status: true, mustChangePassword: true, role: true },
  });
  if (!user) redirect("/login?e=bad");
  if (user.status !== "ACTIVE") redirect("/login?e=disabled");

  /**
   * 强制改密：还在用初始密码的人，除了设置页哪都去不了。
   * 路径从 middleware 注入的 x-pathname 读——用 endsWith("/settings") 判断，
   * 这样教师端和学生端各自的设置页都放行，不会互相跳转成死循环。
   */
  if (user.mustChangePassword && user.role !== "ADMIN") {
    const path = (await headers()).get("x-pathname") ?? "";
    if (!path.endsWith("/settings")) {
      redirect(user.role === "STUDENT" ? "/me/settings" : "/teacher/settings");
    }
  }

  return s;
});

export const requireAdminPage = cache(async (): Promise<SessionPayload> => {
  const s = await requireUserPage();
  if (s.role !== "ADMIN") redirect("/403");
  return s;
});

/** 教师页面。传 classId 时校验班级归属，防止改 URL 越权。 */
export const requireTeacherPage = cache(async (classId?: string): Promise<SessionPayload> => {
  const s = await requireUserPage();
  if (s.role !== "TEACHER") redirect("/403");
  if (classId) {
    const cls = await prisma.classGroup.findUnique({
      where: { id: classId },
      select: { teacherId: true },
    });
    if (!cls || cls.teacherId !== s.uid) redirect("/403");
  }
  return s;
});

export const requireStudentPage = cache(async (): Promise<SessionPayload & { sid: string }> => {
  const s = await requireUserPage();
  if (s.role !== "STUDENT" || !s.sid) redirect("/403");
  return s as SessionPayload & { sid: string };
});

/* ─────────────────────────── 接口用（抛错） ─────────────────────────── */

export async function assertUser(): Promise<SessionPayload> {
  const s = await readSession();
  if (!s) throw new UnauthorizedError();

  // 同 requireUserPage：接口侧也要确认账号仍然有效且已完成强制改密
  const user = await prisma.user.findUnique({
    where: { id: s.uid },
    select: { status: true, mustChangePassword: true, role: true },
  });
  if (!user) throw new UnauthorizedError();
  if (user.status !== "ACTIVE") throw new UnauthorizedError("账号已停用");
  if (user.mustChangePassword && user.role !== "ADMIN") {
    throw new ForbiddenError("请先前往账号设置修改初始密码");
  }

  return s;
}

export async function assertAdmin(): Promise<SessionPayload> {
  const s = await assertUser();
  if (s.role !== "ADMIN") throw new ForbiddenError("仅管理员可操作");
  return s;
}

export async function assertTeacher(classId?: string): Promise<SessionPayload> {
  const s = await assertUser();
  if (s.role !== "TEACHER") throw new ForbiddenError("仅教师可操作");
  if (classId) await assertClassAccess(s, classId, { write: true });
  return s;
}

export async function assertStudent(): Promise<SessionPayload & { sid: string }> {
  const s = await assertUser();
  if (s.role !== "STUDENT" || !s.sid) throw new ForbiddenError("仅学生本人可访问");
  return s as SessionPayload & { sid: string };
}

/**
 * 班级访问校验：
 *  - ADMIN 可读，不可写
 *  - TEACHER 必须是该班班主任，读写皆可
 *  - STUDENT 一律拒绝（学生走个人接口，不碰班级聚合数据）
 */
export async function assertClassAccess(
  session: SessionPayload,
  classId: string,
  opts: { write?: boolean } = {}
): Promise<void> {
  if (session.role === "STUDENT") throw new ForbiddenError();
  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { teacherId: true },
  });
  if (!cls) throw new ForbiddenError("班级不存在");

  if (session.role === "ADMIN") {
    if (opts.write) throw new ForbiddenError("管理员不可修改教学数据");
    return;
  }
  if (cls.teacherId !== session.uid) throw new ForbiddenError("这不是你带的班级");
}
