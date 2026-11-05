/**
 * 开发用：为指定账号签发一个会话 JWT，便于用 curl 验证权限。
 * 用法: node scripts/dev-token.mjs 13900000001
 */
import fs from "node:fs";
import { SignJWT } from "jose";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function loadEnv() {
  const txt = fs.readFileSync(".env", "utf8");
  for (const line of txt.split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

loadEnv();

const loginName = process.argv[2];
if (!loginName) {
  console.error("用法: node scripts/dev-token.mjs <loginName>");
  process.exit(1);
}

const user = await prisma.user.findUnique({
  where: { loginName },
  select: { id: true, role: true, displayName: true, studentId: true },
});

if (!user) {
  console.error("找不到账号:", loginName);
  process.exit(1);
}

const token = await new SignJWT({
  uid: user.id,
  role: user.role,
  name: user.displayName,
  sid: user.studentId ?? undefined,
})
  .setProtectedHeader({ alg: "HS256" })
  .setIssuedAt()
  .setExpirationTime("1h")
  .sign(new TextEncoder().encode(process.env.AUTH_SECRET));

console.log(token);
await prisma.$disconnect();
