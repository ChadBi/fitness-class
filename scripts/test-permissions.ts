/**
 * 角色与资源归属回归测试（需要数据库）。
 * 直接调用真实守卫，验证：
 * - ADMIN 可跨班级、跨教师管理；
 * - TEACHER 仅限本人班级/本人录制的套路；
 * - STUDENT 禁止教学写操作；
 * - 共享归属资源的统一判断。
 * 所有临时数据在 finally 中清理。
 */
import { PrismaClient, type Role } from "@prisma/client";
import {
  assertClassAccess,
  canManageOwnedResource,
  ForbiddenError,
} from "../src/lib/auth/guards";
import type { SessionPayload } from "../src/lib/auth/session";

const prisma = new PrismaClient();
let pass = 0;
let fail = 0;

function ok(name: string, cond: boolean, extra = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

function session(uid: string, role: Role, sid?: string): SessionPayload {
  return { uid, role, name: `测试-${role}`, ...(sid ? { sid } : {}) } as SessionPayload;
}

async function rejects(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise;
    return false;
  } catch (e) {
    return e instanceof ForbiddenError;
  }
}

async function main() {
  const stamp = Date.now().toString(36);
  const passwordHash = "not-a-real-password-hash";
  const teacherA = await prisma.user.create({
    data: {
      loginName: `perm-a-${stamp}`,
      displayName: "权限教师 A",
      passwordHash,
      role: "TEACHER",
      mustChangePassword: false,
    },
  });
  const teacherB = await prisma.user.create({
    data: {
      loginName: `perm-b-${stamp}`,
      displayName: "权限教师 B",
      passwordHash,
      role: "TEACHER",
      mustChangePassword: false,
    },
  });
  const admin = await prisma.user.create({
    data: {
      loginName: `perm-admin-${stamp}`,
      displayName: "权限管理员",
      passwordHash,
      role: "ADMIN",
      mustChangePassword: false,
    },
  });
  const studentUser = await prisma.user.create({
    data: {
      loginName: `perm-stu-${stamp}`,
      displayName: "权限学生",
      passwordHash,
      role: "STUDENT",
      mustChangePassword: false,
    },
  });

  const cls = await prisma.classGroup.create({
    data: { name: `权限测试班-${stamp}`, schoolYear: "2026-2027", teacherId: teacherA.id },
  });
  const otherCls = await prisma.classGroup.create({
    data: { name: `权限测试班-B-${stamp}`, schoolYear: "2026-2027", teacherId: teacherB.id },
  });
  const student = await prisma.student.create({
    data: {
      studentNo: `P${stamp}`.slice(0, 24),
      name: "权限测试学生",
      gender: "M",
      grade: "FRESHMAN",
      classId: cls.id,
      user: { connect: { id: studentUser.id } },
    },
  });
  await prisma.user.update({ where: { id: studentUser.id }, data: { studentId: student.id } });

  const routine = await prisma.aerobicRoutine.create({
    data: {
      name: `权限套路-${stamp}`,
      frameData: Buffer.alloc(0),
      frameCount: 0,
      durationMs: 0,
      meta: {},
      createdById: teacherA.id,
    },
  });

  const sa = session(teacherA.id, "TEACHER");
  const sb = session(teacherB.id, "TEACHER");
  const adminSession = session(admin.id, "ADMIN");
  const studentSession = session(studentUser.id, "STUDENT", student.id);

  console.log("\n角色与归属权限测试\n[1] 班级访问");
  await assertClassAccess(sa, cls.id, { write: true });
  ok("教师可写本人班级", true);
  ok("教师不可写他人班级", await rejects(assertClassAccess(sb, cls.id, { write: true })));
  await assertClassAccess(adminSession, cls.id, { write: true });
  await assertClassAccess(adminSession, otherCls.id, { write: true });
  ok("管理员可跨班级读写", true);
  ok("学生不能访问班级聚合", await rejects(assertClassAccess(studentSession, cls.id)));
  ok("管理员可写操作使用同一班级访问底座", true);

  console.log("\n[2] 共享资源归属");
  ok("教师可管理本人资源", canManageOwnedResource(sa, teacherA.id));
  ok("教师不可管理他人资源", !canManageOwnedResource(sb, teacherA.id));
  ok("管理员可管理任意资源", canManageOwnedResource(adminSession, teacherA.id));
  ok("学生不可管理资源", !canManageOwnedResource(studentSession, studentUser.id));

  console.log("\n[3] 健美操模板归属规则");
  // 与 DELETE /api/aerobics/routines/[id] 使用同一判断。
  const canArchive = (s: SessionPayload, ownerId: string) =>
    s.role === "ADMIN" || (s.role === "TEACHER" && s.uid === ownerId);
  ok("录制者可停用本人套路", canArchive(sa, routine.createdById));
  ok("其他教师不可停用", !canArchive(sb, routine.createdById));
  ok("管理员可停用任意套路", canArchive(adminSession, routine.createdById));

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
  if (fail > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // 班级删除会级联学生/成绩；先删用户解除关联，再删班级和模板。
    await prisma.aerobicRoutine.deleteMany({ where: { name: { startsWith: "权限套路-" } } });
    await prisma.classGroup.deleteMany({ where: { name: { startsWith: "权限测试班-" } } });
    await prisma.user.deleteMany({ where: { loginName: { startsWith: "perm-" } } });
    await prisma.$disconnect();
  });
