"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUserPage } from "@/lib/auth/guards";
import type { Gender, Grade } from "@prisma/client";
import { logAudit } from "@/lib/audit";

/**
 * 班级管理：批次 + 学生（P0-2 / P0-4）
 *
 * 统一入口，所有操作都先校验「这个班是不是当前教师的」，
 * 避免通过改 URL 操作别人的班级。
 */

const GRADES: Grade[] = ["FRESHMAN", "SOPHOMORE", "JUNIOR", "SENIOR"];

async function ownClass(classId: string) {
  const session = await requireUserPage();
  if (session.role !== "TEACHER") redirect("/403");
  const cls = await prisma.classGroup.findFirst({
    where: { id: classId, teacherId: session.uid },
    select: { id: true },
  });
  if (!cls) redirect("/403");
  return cls;
}

function back(classId: string, q: Record<string, string>): never {
  redirect(`/teacher/${classId}/manage?${new URLSearchParams(q).toString()}`);
}

function touch(classId: string) {
  revalidatePath(`/teacher/${classId}/manage`);
  revalidatePath(`/teacher/${classId}`);
  revalidatePath("/teacher");
}

/* ───────────── 批次 ───────────── */

export async function renameBatch(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) back(classId, { e: "batchName" });
  if (name.length > 40) back(classId, { e: "toolong" });

  const b = await prisma.batch.findFirst({ where: { id, classId }, select: { id: true } });
  if (!b) back(classId, { e: "notfound" });

  const before = await prisma.batch.findUniqueOrThrow({ where: { id }, select: { name: true } });
  await prisma.batch.update({ where: { id }, data: { name } });
  const ses = await requireUserPage();
  await logAudit({ actorId: ses.uid, actorName: ses.name, actorRole: ses.role, action: "BATCH_RENAME",
    summary: `批次改名：${before.name} → ${name}`, classId, batchId: id });
  touch(classId);
  back(classId, { ok: "batchRenamed" });
}

export async function deleteBatch(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const id = String(formData.get("id") ?? "");

  const b = await prisma.batch.findFirst({
    where: { id, classId },
    select: { id: true, _count: { select: { results: true } } },
  });
  if (!b) back(classId, { e: "notfound" });

  // 有成绩的批次不允许删：成绩是级联删除，删了无法恢复
  if (b._count.results > 0) back(classId, { e: "batchNotEmpty", n: String(b._count.results) });

  await prisma.batch.delete({ where: { id } });
  const ses2 = await requireUserPage();
  await logAudit({ actorId: ses2.uid, actorName: ses2.name, actorRole: ses2.role, action: "BATCH_DELETE",
    summary: `删除批次（无成绩）`, classId, batchId: id });
  touch(classId);
  back(classId, { ok: "batchDeleted" });
}

export async function createBatch(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const name = String(formData.get("name") ?? "").trim();
  const dateStr = String(formData.get("testDate") ?? "");

  if (!name) back(classId, { e: "batchName" });
  if (name.length > 40) back(classId, { e: "toolong" });
  const testDate = new Date(dateStr);
  if (Number.isNaN(testDate.getTime())) back(classId, { e: "batchDate" });

  // Batch 的 schoolYear 是必填，沿用班级的学年
  const cls = await prisma.classGroup.findUniqueOrThrow({
    where: { id: classId },
    select: { schoolYear: true },
  });
  const created = await prisma.batch.create({ data: { classId, name, testDate, schoolYear: cls.schoolYear } });
  const ses3 = await requireUserPage();
  await logAudit({ actorId: ses3.uid, actorName: ses3.name, actorRole: ses3.role, action: "BATCH_CREATE",
    summary: `新建批次：${name}`, classId, batchId: created.id });
  touch(classId);
  back(classId, { ok: "batchCreated" });
}

/* ───────────── 学生 ───────────── */

export async function addStudent(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const studentNo = String(formData.get("studentNo") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const gender = String(formData.get("gender") ?? "") as Gender;
  const grade = String(formData.get("grade") ?? "") as Grade;

  if (!studentNo) back(classId, { e: "studentNo" });
  if (studentNo.length > 24) back(classId, { e: "toolong" });
  if (!name) back(classId, { e: "studentName" });
  if (name.length > 20) back(classId, { e: "toolong" });
  if (gender !== "M" && gender !== "F") back(classId, { e: "gender" });
  if (!GRADES.includes(grade)) back(classId, { e: "grade" });

  const dup = await prisma.student.findFirst({ where: { studentNo }, select: { id: true } });
  if (dup) back(classId, { e: "studentDup", no: studentNo });

  const st = await prisma.student.create({ data: { classId, studentNo, name, gender, grade } });
  const ses4 = await requireUserPage();
  await logAudit({ actorId: ses4.uid, actorName: ses4.name, actorRole: ses4.role, action: "STUDENT_ADD",
    summary: `添加学生：${name}（${studentNo}）`, classId, studentId: st.id });
  touch(classId);
  back(classId, { ok: "studentAdded" });
}

export async function updateStudent(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const gender = String(formData.get("gender") ?? "") as Gender;
  const grade = String(formData.get("grade") ?? "") as Grade;
  if (!name) back(classId, { e: "studentName" });
  if (name.length > 20) back(classId, { e: "toolong" });

  const s = await prisma.student.findFirst({ where: { id, classId }, select: { id: true } });
  if (!s) back(classId, { e: "notfound" });

  const beforeS = await prisma.student.findUniqueOrThrow({ where: { id }, select: { name: true, gender: true, grade: true } });
  await prisma.student.update({ where: { id }, data: { name, gender, grade } });
  const ses5 = await requireUserPage();
  await logAudit({ actorId: ses5.uid, actorName: ses5.name, actorRole: ses5.role, action: "STUDENT_UPDATE",
    summary: `修改学生：${beforeS.name} → ${name}`,
    classId, studentId: id, detail: { before: beforeS, after: { name, gender, grade } } });
  touch(classId);
  back(classId, { ok: "studentUpdated" });
}

export async function deleteStudent(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  await ownClass(classId);
  const id = String(formData.get("id") ?? "");

  const s = await prisma.student.findFirst({
    where: { id, classId },
    select: { id: true, _count: { select: { results: true } } },
  });
  if (!s) back(classId, { e: "notfound" });
  if (s._count.results > 0) back(classId, { e: "studentHasResults", n: String(s._count.results) });

  const beforeD = await prisma.student.findUniqueOrThrow({ where: { id }, select: { name: true, studentNo: true } });
  await prisma.student.delete({ where: { id } });
  const ses6 = await requireUserPage();
  await logAudit({ actorId: ses6.uid, actorName: ses6.name, actorRole: ses6.role, action: "STUDENT_DELETE",
    summary: `删除学生：${beforeD.name}（${beforeD.studentNo}）`, classId, studentId: id });
  touch(classId);
  back(classId, { ok: "studentDeleted" });
}

/** 转班：只允许没有成绩的学生，避免历史成绩跟着串班 */
export async function transferStudent(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const toClassId = String(formData.get("toClassId") ?? "");
  await ownClass(classId);
  if (!toClassId || toClassId === classId) back(classId, { e: "transferTarget" });
  await ownClass(toClassId);

  const id = String(formData.get("id") ?? "");
  const s = await prisma.student.findFirst({
    where: { id, classId },
    select: { name: true, studentNo: true, _count: { select: { results: true } } },
  });
  if (!s) back(classId, { e: "notfound" });
  if (s._count.results > 0) back(classId, { e: "studentHasResults", n: String(s._count.results) });

  const target = await prisma.classGroup.findUniqueOrThrow({
    where: { id: toClassId },
    select: { name: true },
  });

  await prisma.student.update({ where: { id }, data: { classId: toClassId } });
  const ses = await requireUserPage();
  await logAudit({
    actorId: ses.uid, actorName: ses.name, actorRole: ses.role,
    action: "STUDENT_TRANSFER",
    summary: `转班：${s.name}（${s.studentNo}）→ ${target.name}`,
    classId, studentId: id,
  });

  revalidatePath(`/teacher/${toClassId}/manage`);
  touch(classId);
  back(classId, { ok: "studentTransferred" });
}
