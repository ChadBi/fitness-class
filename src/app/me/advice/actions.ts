"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { getOrCreateAdvice } from "@/lib/ai/advice";

export async function regenerateMyAdvice(formData: FormData) {
  const session = await requireStudentPage();
  const batchId = String(formData.get("batchId") ?? "");

  // 只允许对自己所在班级的批次生成，防止越权写入他人数据
  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: { classId: true },
  });
  if (!student) return;

  const batch = await prisma.batch.findFirst({
    where: { id: batchId, classId: student.classId },
    select: { id: true },
  });
  if (!batch) return;

  await getOrCreateAdvice(session.sid, batch.id, { force: true });
  revalidatePath("/me/advice");
}
