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

  const nos = [...new Set(parsed.rows.map((r) => r.studentNo))];
  const [existingStudents, existingUsers] = nos.length
    ? await Promise.all([
        prisma.student.findMany({
          where: { studentNo: { in: nos } },
          select: { studentNo: true, classId: true },
        }),
        prisma.user.findMany({
          where: { loginName: { in: nos } },
          select: { loginName: true },
        }),
      ])
    : [[], []];

  const studentClassByNo = new Map(existingStudents.map((s) => [s.studentNo, s.classId]));
  const userLoginSet = new Set(existingUsers.map((u) => u.loginName));
  const seenNos = new Set<string>();
  const toCreate: typeof parsed.rows = [];

  for (const row of parsed.rows) {
    if (seenNos.has(row.studentNo)) {
      skipped++;
      warnings.push(`学号 ${row.studentNo} 在文件中重复，已跳过`);
      continue;
    }
    seenNos.add(row.studentNo);

    const existingClassId = studentClassByNo.get(row.studentNo);
    if (existingClassId !== undefined || userLoginSet.has(row.studentNo)) {
      skipped++;
      if (existingClassId !== undefined && existingClassId !== classId) {
        warnings.push(`学号 ${row.studentNo} 已在其他班级，未导入`);
      } else if (existingClassId === undefined) {
        warnings.push(`账号 ${row.studentNo} 已存在，未导入`);
      }
      continue;
    }
    toCreate.push(row);
  }

  // 分批并发做 bcrypt（每批 8 个），既避免 100 人串行耗时过长，也不打满事件循环
  const HASH_CONCURRENCY = 8;
  for (let i = 0; i < toCreate.length; i += HASH_CONCURRENCY) {
    const chunk = toCreate.slice(i, i + HASH_CONCURRENCY);
    const hashes = await Promise.all(
      chunk.map((row) => hashPassword(initialPasswordFor(row.studentNo)))
    );
    for (let j = 0; j < chunk.length; j++) {
      const row = chunk[j]!;
      const pwd = hashes[j]!;
      try {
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
                mustChangePassword: true,
              },
            },
          },
        });
        imported++;
      } catch (e) {
        if ((e as { code?: string })?.code === "P2002") {
          skipped++;
          continue;
        }
        throw e;
      }
    }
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
