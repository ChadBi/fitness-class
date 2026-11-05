"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertTeacher } from "@/lib/auth/guards";
import { getOrCreateAdvice } from "@/lib/ai/advice";

export async function regenerateStudentAdvice(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const studentId = String(formData.get("studentId") ?? "");
  const batchId = String(formData.get("batchId") ?? "");

  await assertTeacher(classId);

  // 学生必须属于该班，批次也必须属于该班
  const [student, batch] = await Promise.all([
    prisma.student.findFirst({ where: { id: studentId, classId }, select: { id: true } }),
    prisma.batch.findFirst({ where: { id: batchId, classId }, select: { id: true } }),
  ]);
  if (!student || !batch) return;

  await getOrCreateAdvice(studentId, batchId, { force: true });
  revalidatePath(`/teacher/${classId}/student/${studentId}`);
}
