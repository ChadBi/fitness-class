"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { setSessionCookie, homeFor, clearSessionCookie } from "@/lib/auth/session";
import {
  isLocked,
  lockSeconds,
  recordFailure,
  clearAccount,
  accountKey,
  ipKey,
  ACCOUNT_LIMIT,
  IP_LIMIT,
} from "@/lib/auth/rate-limit";

async function clientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return h.get("x-real-ip") ?? "unknown";
}

export async function loginAction(formData: FormData) {
  const loginName = String(formData.get("loginName") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!loginName || !password) redirect("/login?e=empty");

  const ip = await clientIp();
  const aKey = accountKey(loginName);
  const iKey = ipKey(ip);

  // 账号维度严格（防猜本账号）；IP 维度宽松（防批量扫描，但不能锁住整栋宿舍楼）
  if (isLocked(aKey, ACCOUNT_LIMIT) || isLocked(iKey, IP_LIMIT)) {
    const secs = Math.max(lockSeconds(aKey, ACCOUNT_LIMIT), lockSeconds(iKey, IP_LIMIT));
    redirect(`/login?e=locked&s=${secs}`);
  }

  const user = await prisma.user.findUnique({
    where: { loginName },
    select: {
      id: true,
      passwordHash: true,
      role: true,
      displayName: true,
      status: true,
      studentId: true,
    },
  });

  // 统一错误提示，不区分「账号不存在」与「密码错误」，避免被用来枚举账号
  const ok =
    !!user && user.status === "ACTIVE" && (await verifyPassword(password, user.passwordHash));

  if (!ok) {
    recordFailure(aKey, ACCOUNT_LIMIT.windowMs);
    recordFailure(iKey, IP_LIMIT.windowMs);
    redirect("/login?e=bad");
  }

  clearAccount(aKey);

  await setSessionCookie({
    uid: user.id,
    role: user.role,
    name: user.displayName,
    sid: user.studentId ?? undefined,
  });

  redirect(homeFor(user.role));
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/login");
}
