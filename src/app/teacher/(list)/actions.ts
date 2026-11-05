"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUserPage } from "@/lib/auth/guards";
import { logAudit } from "@/lib/audit";

/**
 * 班级管理（P0）
 *
 * 只允许教师操作自己名下的班级；删除前必须确认班内没有任何学生和批次，
 * 避免误删带走整班成绩（成绩是 onDelete: Cascade，删了就没了）。
 */

async function currentTeacher() {
  const session = await requireUserPage();
  if (session.role !== "TEACHER") redirect("/403");
  return session;
}

function back(q: Record<string, string>): never {
  redirect(`/teacher?${new URLSearchParams(q).toString()}`);
}

export async function createClass(formData: FormData) {
  const session = await currentTeacher();
  const name = String(formData.get("name") ?? "").trim();
  const schoolYear = String(formData.get("schoolYear") ?? "").trim();

  if (!name) back({ e: "name" });
  if (name.length > 40) back({ e: "toolong" });
  if (!/^\d{4}-\d{4}$/.test(schoolYear)) back({ e: "year" });

  const dup = await prisma.classGroup.findFirst({
    where: { teacherId: session.uid, name, schoolYear },
    select: { id: true },
  });
  if (dup) back({ e: "dup" });

  const created = await prisma.classGroup.create({
    data: { name, schoolYear, teacherId: session.uid },
  });
  await logAudit({
    actorId: session.uid, actorName: session.name, actorRole: session.role,
    action: "CLASS_CREATE", summary: `新建班级：${name}（${schoolYear}）`, classId: created.id,
  });

  revalidatePath("/teacher");
  back({ ok: "created" });
}

export async function deleteClass(formData: FormData) {
  const session = await currentTeacher();
  const id = String(formData.get("id") ?? "");
  if (!id) back({ e: "id" });

  const cls = await prisma.classGroup.findFirst({
    where: { id, teacherId: session.uid },
    select: { id: true, _count: { select: { students: true, batches: true } } },
  });
  if (!cls) back({ e: "notfound" });

  // 有数据就不让删：成绩是级联删除，误删无法恢复
  if (cls._count.students > 0 || cls._count.batches > 0) {
    back({ e: "notempty", n: String(cls._count.students), b: String(cls._count.batches) });
  }

  const before = await prisma.classGroup.findUniqueOrThrow({
    where: { id }, select: { name: true, schoolYear: true },
  });
  await prisma.classGroup.delete({ where: { id } });
  await logAudit({
    actorId: session.uid, actorName: session.name, actorRole: session.role,
    action: "CLASS_DELETE", summary: `删除班级：${before.name}（${before.schoolYear}）`, classId: id,
  });

  revalidatePath("/teacher");
  back({ ok: "deleted" });
}

export async function renameClass(formData: FormData) {
  const session = await currentTeacher();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) back({ e: "name" });
  if (name.length > 40) back({ e: "toolong" });

  const cls = await prisma.classGroup.findFirst({
    where: { id, teacherId: session.uid },
    select: { name: true, schoolYear: true },
  });
  if (!cls) back({ e: "notfound" });
  if (cls.name === name) back({ ok: "renamed" });

  const dup = await prisma.classGroup.findFirst({
    where: { teacherId: session.uid, name, schoolYear: cls.schoolYear, NOT: { id } },
    select: { id: true },
  });
  if (dup) back({ e: "dup" });

  await prisma.classGroup.update({ where: { id }, data: { name } });
  await logAudit({
    actorId: session.uid, actorName: session.name, actorRole: session.role,
    action: "CLASS_RENAME", summary: `班级改名：${cls.name} → ${name}`, classId: id,
  });

  revalidatePath("/teacher");
  back({ ok: "renamed" });
}
