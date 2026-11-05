import { prisma } from "@/lib/db";
import { hashPassword, initialPasswordFor } from "@/lib/auth/password";
import { parseStudentSheet, parseScoreSheet, type RowError } from "./parse";
import { persistScores, type CellUpdate } from "@/lib/save-scores";
import { STANDARD } from "@/lib/standard";
import { HEIGHT_CODE, WEIGHT_CODE } from "@/lib/items";

/** 身高体重不是评分项目，但必须写入（BMI 依赖它们） */
const MEASURE_CODES = new Set<string>([HEIGHT_CODE, WEIGHT_CODE]);

export interface ImportReport {
  ok: boolean;
  kind: "students" | "scores";
  total: number;
  imported: number;
  skipped: number;
  errors: RowError[];
  warnings: string[];
  fatal?: string;
}

function fail(kind: "students" | "scores", msg: string): ImportReport {
  return { ok: false, kind, total: 0, imported: 0, skipped: 0, errors: [], warnings: [], fatal: msg };
}

/* ────────────────────── 学生名单 ────────────────────── */

export async function doImportStudents(classId: string, buf: ArrayBuffer): Promise<ImportReport> {
  let parsed;
  try {
    parsed = await parseStudentSheet(buf);
  } catch {
    return fail("students", "文件无法解析，请确认是 .xlsx 格式且第一行是表头");
  }

  const warnings: string[] = [];
  let imported = 0;
  let skipped = 0;
  const errors = [...parsed.errors];

  for (const row of parsed.rows) {
    const exists = await prisma.student.findUnique({
      where: { studentNo: row.studentNo },
      select: { id: true, classId: true },
    });
    if (exists) {
      skipped++;
      if (exists.classId !== classId) {
        warnings.push(`学号 ${row.studentNo} 已在其他班级，未导入`);
      }
      continue;
    }

    const pwd = await hashPassword(initialPasswordFor(row.studentNo));
    await prisma.student.create({
      data: {
        studentNo: row.studentNo,
        name: row.name,
        gender: row.gender,
        grade: row.grade,
        classId,
        user: {
          create: {
            loginName: row.studentNo,
            passwordHash: pwd,
            role: "STUDENT",
            displayName: row.name,
            mustChangePassword: false,
          },
        },
      },
    });
    imported++;
  }

  return {
    ok: true,
    kind: "students",
    total: parsed.rows.length + parsed.errors.length,
    imported,
    skipped,
    errors,
    warnings,
  };
}

/* ────────────────────── 成绩 ────────────────────── */

export async function doImportScores(
  classId: string,
  batchId: string,
  buf: ArrayBuffer
): Promise<ImportReport> {
  const batch = await prisma.batch.findFirst({
    where: { id: batchId, classId },
    select: { id: true },
  });
  if (!batch) return fail("scores", "批次不属于该班级");

  let parsed;
  try {
    parsed = await parseScoreSheet(buf);
  } catch {
    return fail("scores", "文件无法解析，请确认是 .xlsx 格式且第一行是表头");
  }

  const students = await prisma.student.findMany({
    where: { classId },
    select: { id: true, studentNo: true, name: true, gender: true },
  });
  const byNo = new Map(students.map((s) => [s.studentNo, s]));

  const updates: CellUpdate[] = [];
  const errors = [...parsed.errors];
  const warnings: string[] = [];
  let imported = 0;
  let skipped = 0;

  for (const row of parsed.rows) {
    const stu = byNo.get(row.studentNo);
    if (!stu) {
      errors.push({ row: row.row, message: `学号 ${row.studentNo} 不在本班名单中` });
      skipped++;
      continue;
    }

    let wrote = 0;
    const ignored: string[] = [];
    for (const [code, raw] of Object.entries(row.values)) {
      const meta = STANDARD.items[code];
      // 身高体重不在评分项目里，但要照常写入，否则 BMI 无法计算
      if (!meta) {
        if (MEASURE_CODES.has(code)) {
          updates.push({ studentId: stu.id, itemCode: code, rawValue: raw });
          wrote++;
        }
        continue;
      }
      // 男女项目不同：不属于该生的项目直接忽略，不写入
      if (meta.gender !== "ALL" && meta.gender !== stu.gender) {
        ignored.push(meta.name);
        continue;
      }
      updates.push({ studentId: stu.id, itemCode: code, rawValue: raw });
      wrote++;
    }

    if (ignored.length > 0) {
      warnings.push(`${stu.name}：${ignored.join("、")} 不属于该生测试项目，已忽略`);
    }
    if (wrote === 0) {
      skipped++;
      continue;
    }
    imported++;
  }

  if (updates.length > 0) {
    await persistScores({ batchId, classId, updates, exemptChanges: [] });
  }

  return {
    ok: true,
    kind: "scores",
    total: parsed.rows.length + parsed.errors.length,
    imported,
    skipped,
    errors,
    warnings: warnings.slice(0, 30),
  };
}
