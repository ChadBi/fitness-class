import { prisma } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

/**
 * 修改当前登录用户的密码。
 *
 * 抽出来是因为教师端和学生端都要用，而原来的实现把跳转目标写死成
 * `/teacher/settings`，学生端根本没法复用。
 *
 * 成功后会清掉 mustChangePassword 标记——这是强制改密的解锁点。
 */
export async function changeOwnPassword(
  userId: string,
  formData: FormData
): Promise<{ ok: true } | { ok: false; code: "short" | "mismatch" | "bad" }> {
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (next.length < 6) return { ok: false, code: "short" };
  if (next !== confirm) return { ok: false, code: "mismatch" };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user || !(await verifyPassword(current, user.passwordHash))) {
    return { ok: false, code: "bad" };
  }

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false },
  });

  return { ok: true };
}
