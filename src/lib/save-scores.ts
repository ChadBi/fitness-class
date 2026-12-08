import { prisma } from "./db";
import { computeFor } from "./items";

export interface CellUpdate {
  studentId: string;
  itemCode: string;
  rawValue: string;
}

/**
 * 免测标记用的占位记录代码。
 *
 * 免测状态目前存在 ScoreRecord.isExempt 上。如果某个学生一条成绩都没有，
 * updateMany 一行也改不到，免测就会静默丢失。所以额外写一条占位记录承载它。
 * 以 __ 开头，评分与导入都会跳过，不会被当成真实项目。
 */
export const EXEMPT_MARKER = "__exempt__";

export interface SaveInput {
  batchId: string;
  classId: string;
  updates: CellUpdate[];
  exemptChanges: Array<{ studentId: string; isExempt: boolean }>;
}

export interface SaveResult {
  ok: true;
  savedCells: number;
  results: Array<{ studentId: string; totalScore: number | null; grade: string }>;
}

/** 批量重算多个学生的 BatchResult（2 次查询 + 1 次事务） */
export async function recomputeMany(batchId: string, studentIds: string[]) {
  if (studentIds.length === 0) return [];
  const uniqueIds = [...new Set(studentIds)];

  const [students, allRecords] = await Promise.all([
    prisma.student.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, gender: true, grade: true },
    }),
    prisma.scoreRecord.findMany({
      where: { batchId, studentId: { in: uniqueIds } },
      select: { studentId: true, itemCode: true, rawValue: true, isExempt: true },
    }),
  ]);

  const byStudent = new Map<string, Array<{ itemCode: string; rawValue: string; isExempt: boolean }>>();
  for (const rec of allRecords) {
    const arr = byStudent.get(rec.studentId);
    if (arr) arr.push(rec);
    else byStudent.set(rec.studentId, [rec]);
  }

  const now = new Date();
  const results: Array<{ studentId: string; totalScore: number | null; grade: string }> = [];
  const ops = students.map((student) => {
    const r = computeFor(student.gender, student.grade, byStudent.get(student.id) ?? []);
    results.push({ studentId: student.id, totalScore: r.totalScore, grade: r.grade });
    return prisma.batchResult.upsert({
      where: { batchId_studentId: { batchId, studentId: student.id } },
      create: {
        batchId,
        studentId: student.id,
        standardScore: r.standardScore,
        bonusScore: r.bonusScore,
        totalScore: r.totalScore,
        grade: r.grade,
        itemScores: r.breakdown as never,
        source: "COMPUTED",
      },
      update: {
        standardScore: r.standardScore,
        bonusScore: r.bonusScore,
        totalScore: r.totalScore,
        grade: r.grade,
        itemScores: r.breakdown as never,
        source: "COMPUTED",
        computedAt: now,
      },
    });
  });

  if (ops.length > 0) await prisma.$transaction(ops);
  return results;
}

/** 重算单个学生的 BatchResult */
export async function recomputeOne(batchId: string, studentId: string) {
  const res = await recomputeMany(batchId, [studentId]);
  return res[0] ?? null;
}

/**
 * 落库 + 重算。不含鉴权与 revalidate，便于脚本直接测试。
 * 调用方（server action）必须先做 assertTeacher 校验。
 */
export async function persistScores(input: SaveInput): Promise<SaveResult> {
  const { batchId, classId, updates, exemptChanges } = input;

  const batch = await prisma.batch.findFirst({
    where: { id: batchId, classId },
    select: { id: true },
  });
  if (!batch) throw new Error("批次不属于该班级");

  // 合法学号集合，防止跨班写入
  const validStudents = await prisma.student.findMany({
    where: { classId },
    select: { id: true },
  });
  const allowed = new Set(validStudents.map((s) => s.id));

  const affected = new Set<string>();

  const cellOps = updates
    .filter((u) => allowed.has(u.studentId))
    .map((u) => {
      affected.add(u.studentId);
      const raw = String(u.rawValue ?? "").trim();
      if (raw === "") {
        // 清空 = 删除该记录，而不是存空串
        return prisma.scoreRecord.deleteMany({
          where: { batchId, studentId: u.studentId, itemCode: u.itemCode },
        });
      }
      return prisma.scoreRecord.upsert({
        where: {
          batchId_studentId_itemCode: { batchId, studentId: u.studentId, itemCode: u.itemCode },
        },
        create: { batchId, studentId: u.studentId, itemCode: u.itemCode, rawValue: raw },
        update: { rawValue: raw },
      });
    });

  const exemptOps = exemptChanges
    .filter((e) => allowed.has(e.studentId))
    .flatMap((e) => {
      affected.add(e.studentId);
      return [
        prisma.scoreRecord.updateMany({
          where: { batchId, studentId: e.studentId },
          data: { isExempt: e.isExempt },
        }),
        // 还没有任何成绩的学生，上面这条改不到任何行，靠这条占位记录承载免测状态
        prisma.scoreRecord.upsert({
          where: {
            batchId_studentId_itemCode: {
              batchId,
              studentId: e.studentId,
              itemCode: EXEMPT_MARKER,
            },
          },
          create: {
            batchId,
            studentId: e.studentId,
            itemCode: EXEMPT_MARKER,
            rawValue: "",
            isExempt: e.isExempt,
          },
          update: { isExempt: e.isExempt },
        }),
      ];
    });

  await prisma.$transaction([...cellOps, ...exemptOps]);

  /**
   * 成绩变了，基于旧成绩生成的 AI 内容就作废。
   * 否则老师改完分数，学生看到的仍是按旧成绩写的训练建议，班级简报也是旧的。
   */
  if (affected.size > 0) {
    await prisma.aiArtifact.deleteMany({
      where: {
        batchId,
        OR: [{ type: "ADVICE", studentId: { in: [...affected] } }, { type: "BRIEF" }],
      },
    });
  }

  const results = await recomputeMany(batchId, [...affected]);

  return { ok: true, savedCells: updates.length, results };
}
