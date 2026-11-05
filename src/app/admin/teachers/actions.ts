"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { assertAdmin } from "@/lib/auth/guards";
import { hashPassword, TEACHER_INITIAL_PASSWORD } from "@/lib/auth/password";

const PHONE = /^1[3-9]\d{9}$/;

export async function createTeacher(formData: FormData) {
  const session = await assertAdmin();

  const phone = String(formData.get("phone") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();

  if (!PHONE.test(phone)) redirect("/admin/teachers?e=phone");
  if (!name) redirect("/admin/teachers?e=name");

  const exists = await prisma.user.findUnique({ where: { loginName: phone }, select: { id: true } });
  if (exists) redirect("/admin/teachers?e=dup");

  await prisma.user.create({
    data: {
      loginName: phone,
      passwordHash: await hashPassword(TEACHER_INITIAL_PASSWORD),
      role: "TEACHER",
      displayName: name,
      mustChangePassword: true,
    },
  });

  revalidatePath("/admin/teachers");
  revalidatePath("/admin");
  redirect("/admin/teachers?ok=created");
}

export async function resetTeacherPassword(formData: FormData) {
  await assertAdmin();
  const userId = String(formData.get("userId") ?? "");

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  // 只允许重置教师账号，避免误改管理员
  if (!target || target.role !== "TEACHER") redirect("/admin/teachers?e=notfound");

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(TEACHER_INITIAL_PASSWORD),
      mustChangePassword: true,
    },
  });

  revalidatePath("/admin/teachers");
  redirect("/admin/teachers?ok=reset");
}

export async function toggleTeacherStatus(formData: FormData) {
  const session = await assertAdmin();
  const userId = String(formData.get("userId") ?? "");

  if (userId === session.uid) redirect("/admin/teachers?e=self");

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, status: true },
  });
  if (!target || target.role !== "TEACHER") redirect("/admin/teachers?e=notfound");

  await prisma.user.update({
    where: { id: userId },
    data: { status: target.status === "ACTIVE" ? "DISABLED" : "ACTIVE" },
  });

  revalidatePath("/admin/teachers");
  revalidatePath("/admin");
  redirect("/admin/teachers?ok=status");
}
