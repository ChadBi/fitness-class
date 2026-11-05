"use server";

import { revalidatePath } from "next/cache";
import { assertTeacher } from "@/lib/auth/guards";
import { doImportStudents, doImportScores, type ImportReport } from "@/lib/excel/import";

async function readFile(formData: FormData): Promise<ArrayBuffer | null> {
  const f = formData.get("file");
  if (!f || typeof f === "string") return null;
  const file = f as File;
  if (file.size === 0) return null;
  if (file.size > 8 * 1024 * 1024) return null;
  return await file.arrayBuffer();
}

function fail(kind: "students" | "scores", msg: string): ImportReport {
  return { ok: false, kind, total: 0, imported: 0, skipped: 0, errors: [], warnings: [], fatal: msg };
}

export async function importStudents(
  _prev: ImportReport | null,
  formData: FormData
): Promise<ImportReport> {
  const classId = String(formData.get("classId") ?? "");
  await assertTeacher(classId);

  const buf = await readFile(formData);
  if (!buf) return fail("students", "请选择文件（.xlsx，不超过 8MB）");

  const report = await doImportStudents(classId, buf);
  revalidatePath(`/teacher/${classId}`);
  revalidatePath(`/teacher/${classId}/import`);
  return report;
}

export async function importScores(
  _prev: ImportReport | null,
  formData: FormData
): Promise<ImportReport> {
  const classId = String(formData.get("classId") ?? "");
  const batchId = String(formData.get("batchId") ?? "");
  await assertTeacher(classId);

  const buf = await readFile(formData);
  if (!buf) return fail("scores", "请选择文件（.xlsx，不超过 8MB）");

  const report = await doImportScores(classId, batchId, buf);
  revalidatePath(`/teacher/${classId}`);
  revalidatePath(`/teacher/${classId}/entry`);
  revalidatePath(`/teacher/${classId}/import`);
  return report;
}
