"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { assertTeacher } from "@/lib/auth/guards";
import { persistScores, type SaveInput, type SaveResult } from "@/lib/save-scores";
import { logAudit } from "@/lib/audit";
import { requireUserPage } from "@/lib/auth/guards";

export async function saveScores(input: SaveInput): Promise<SaveResult> {
  // 服务端守卫：必须是这个班的班主任
  await assertTeacher(input.classId);

  const res = await persistScores(input);

  // 审计：改分是最容易被追问的操作，必须留痕
  try {
    const session = await requireUserPage();
    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "SCORE_SAVE",
      summary: "保存成绩",
      classId: input.classId,
      batchId: input.batchId,
    });
  } catch {
    /* 审计失败不影响保存 */
  }

  revalidatePath(`/teacher/${input.classId}`);
  revalidatePath(`/teacher/${input.classId}/entry`);

  return res;
}

/** 新建测试批次 */
export async function createBatch(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const schoolYear = String(formData.get("schoolYear") ?? "").trim();
  const testDate = String(formData.get("testDate") ?? "");

  await assertTeacher(classId);
  if (!name || !schoolYear || !testDate) throw new Error("批次信息不完整");

  await prisma.batch.create({
    data: {
      classId,
      name,
      schoolYear,
      testDate: new Date(testDate),
      standardVersion: "2014",
      status: "ACTIVE",
    },
  });

  revalidatePath(`/teacher/${classId}/entry`);
}
