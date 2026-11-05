"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth/guards";
import { generateDemoData, clearDemoData } from "@/lib/demo";

export async function createDemo(formData: FormData) {
  await assertAdmin();

  const classCount = Number(formData.get("classCount") ?? 2);
  const studentsPerClass = Number(formData.get("studentsPerClass") ?? 25);
  const batchCount = Number(formData.get("batchCount") ?? 2);

  const r = await generateDemoData({ classCount, studentsPerClass, batchCount });

  revalidatePath("/admin");
  revalidatePath("/admin/demo");
  redirect(
    `/admin/demo?ok=created&c=${r.classes}&s=${r.students}&b=${r.batches}`
  );
}

export async function removeDemo() {
  await assertAdmin();
  const r = await clearDemoData();

  revalidatePath("/admin");
  revalidatePath("/admin/demo");
  redirect(`/admin/demo?ok=cleared&c=${r.classes}&s=${r.students}`);
}
