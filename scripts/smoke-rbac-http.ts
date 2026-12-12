/**
 * 真实 HTTP 角色权限冒烟。需要先启动应用：
 *   npm run dev
 *   npm run test:rbac:http
 *
 * 可选 BASE_URL，默认 http://127.0.0.1:3000。
 * 创建临时教师/管理员/学生、班级、题库、知识库与套路，结束后清理。
 * 不测试 Server Action 的表单协议，也不替代完整浏览器 E2E。
 */
import { PrismaClient, type Role } from "@prisma/client";
import { SignJWT } from "jose";
import { loadTestEnv } from "./lib/load-env";

loadTestEnv();
const prisma = new PrismaClient();
const BASE_URL = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const HOST_HEADER = process.env.SMOKE_HOST_HEADER || undefined;
let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function token(user: { id: string; role: Role; displayName: string }) {
  return new SignJWT({ uid: user.id, role: user.role, name: user.displayName })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(process.env.AUTH_SECRET));
}

async function request(path: string, jwt: string | null, method = "GET") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    return await fetch(`${BASE_URL}${path}`, {
      method,
      redirect: "manual",
      headers: {
        ...(jwt ? { Cookie: `fc_session=${jwt}` } : {}),
        ...(HOST_HEADER ? { Host: HOST_HEADER } : {}),
        ...(method === "DELETE" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "DELETE" ? { body: "{}" } : {}),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  if (!process.env.AUTH_SECRET) throw new Error("缺少 AUTH_SECRET");
  const stamp = Date.now().toString(36);
  const passwordHash = "unused";
  const mkUser = async (role: Role, prefix: string) =>
    prisma.user.create({
      data: {
        loginName: `http-${prefix}-${stamp}`,
        displayName: `HTTP${role}`,
        passwordHash,
        role,
        mustChangePassword: false,
      },
    });

  const teacherA = await mkUser("TEACHER", "a");
  const teacherB = await mkUser("TEACHER", "b");
  const admin = await mkUser("ADMIN", "admin");
  const student = await mkUser("STUDENT", "student");
  const cls = await prisma.classGroup.create({
    data: { name: `HTTP权限-A-${stamp}`, schoolYear: "2026-2027", teacherId: teacherA.id },
  });
  const bank = await prisma.questionBank.create({
    data: { title: `HTTP权限题库-${stamp}`, teacherId: teacherB.id },
  });
  const doc = await prisma.kbDocument.create({
    data: {
      fileName: `http-permission-${stamp}.txt`,
      mime: "text/plain",
      sizeBytes: 0,
      scope: "TEACHER_PRIVATE",
      ownerId: teacherB.id,
      status: "PARSED",
    },
  });
  const routine = await prisma.aerobicRoutine.create({
    data: {
      name: `HTTP权限套路-${stamp}`,
      frameData: Buffer.alloc(0),
      frameCount: 0,
      durationMs: 0,
      meta: {},
      createdById: teacherA.id,
    },
  });

  const [a, b, root, stu] = await Promise.all([
    token(teacherA),
    token(teacherB),
    token(admin),
    token(student),
  ]);

  console.log(`\nHTTP RBAC 冒烟：${BASE_URL}\n[1] 页面`);
  let res = await request("/teacher", null);
  check("未登录访问 /teacher 跳转登录", res.status === 307 && (res.headers.get("location") ?? "").includes("/login"), `HTTP ${res.status}`);

  res = await request(`/teacher/${cls.id}`, root);
  check("管理员可进入任意教师班级", res.status === 200, `HTTP ${res.status}`);
  res = await request(`/teacher/${cls.id}`, b);
  check("其他教师进入他人班级被重定向", res.status === 307 && (res.headers.get("location") ?? "").includes("/403"), `HTTP ${res.status}`);
  res = await request("/teacher", stu);
  check("学生不能进入教学工作台", res.status === 307, `HTTP ${res.status}`);
  res = await request("/teacher/exam", root);
  check("管理员可打开考试工作台", res.status === 200, `HTTP ${res.status}`);
  res = await request("/teacher/kb", root);
  check("管理员可打开全部知识库", res.status === 200, `HTTP ${res.status}`);

  console.log("\n[2] API 与资源归属");
  res = await request(`/teacher/${cls.id}/export`, b);
  check("其他教师不能导出班级成绩", res.status === 403, `HTTP ${res.status}`);
  res = await request(`/api/exam/banks/${bank.id}/questions`, a);
  check("普通教师读取他教师题库返回404", res.status === 404, `HTTP ${res.status}`);
  res = await request(`/api/exam/banks/${bank.id}/questions`, root);
  check("管理员可读取任意题库", res.status === 200, `HTTP ${res.status}`);
  const forbiddenGrant = await fetch(`${BASE_URL}/api/kb/documents/${doc.id}/grants`, {
    method: "PUT",
    headers: { Cookie: `fc_session=${a}`, "Content-Type": "application/json" },
    body: JSON.stringify({ classIds: [] }),
    signal: AbortSignal.timeout(90_000),
  });
  check("非 owner 教师不能配置他人文档授权", forbiddenGrant.status === 404, `HTTP ${forbiddenGrant.status}`);
  // 用空 classIds 验证管理员可进入授权事务；请求体另行发送。
  const grantRes = await fetch(`${BASE_URL}/api/kb/documents/${doc.id}/grants`, {
    method: "PUT",
    headers: {
      Cookie: `fc_session=${root}`,
      "Content-Type": "application/json",
      ...(HOST_HEADER ? { Host: HOST_HEADER } : {}),
    },
    body: JSON.stringify({ classIds: [] }),
  });
  check("管理员可管理任意私有文档授权", grantRes.status === 200, `HTTP ${grantRes.status}`);
  res = await request(`/api/aerobics/routines/${routine.id}`, b, "DELETE");
  check("其他教师不能停用他人健美操套路", res.status === 403, `HTTP ${res.status}`);
  res = await request(`/api/aerobics/routines/${routine.id}`, root, "DELETE");
  check("管理员可停用任意健美操套路", res.status === 200, `HTTP ${res.status}`);

  console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
  if (fail) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.agentConversation.deleteMany({ where: { user: { loginName: { startsWith: "http-" } } } }).catch(() => {});
    await prisma.kbClassGrant.deleteMany({ where: { document: { fileName: { startsWith: "http-permission-" } } } });
    await prisma.kbDocument.deleteMany({ where: { fileName: { startsWith: "http-permission-" } } });
    await prisma.aerobicRoutine.deleteMany({ where: { name: { startsWith: "HTTP权限套路-" } } });
    await prisma.questionBank.deleteMany({ where: { title: { startsWith: "HTTP权限题库-" } } });
    await prisma.classGroup.deleteMany({ where: { name: { startsWith: "HTTP权限-A-" } } });
    await prisma.user.deleteMany({ where: { loginName: { startsWith: "http-" } } });
    await prisma.$disconnect();
  });
