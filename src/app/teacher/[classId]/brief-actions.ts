"use server";

import { revalidatePath } from "next/cache";
import { assertTeacher } from "@/lib/auth/guards";
import { generateClassBrief } from "@/lib/ai/brief";

export async function generateBrief(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const batchId = String(formData.get("batchId") ?? "");

  await assertTeacher(classId);

  await generateClassBrief(classId, batchId);
  revalidatePath(`/teacher/${classId}`);
}
