import { prisma } from "@/lib/db";
import type { BreakdownRow } from "@/lib/items";
import type { Gender } from "@prisma/client";

/**
 * 图表用的数据查询。
 *
 * 单独放一个文件，是因为页面里已经有主查询了，
 * 这里只补「画图还需要什么」，避免把页面逻辑搅在一起。
 */

/** 雷达图轴标签要短，项目全名在图上放不下 */
export const SHORT_ITEM_LABEL: Record<string, string> = {
  bmi: "BMI",
  vitalCapacity: "肺活量",
  sprint50: "50 米",
  sitAndReach: "体前屈",
  standingLongJump: "立定跳远",
  pullUp: "引体向上",
  sitUp60: "仰卧起坐",
  run1000: "1000 米",
  run800: "800 米",
};

/** 某批次、某性别的逐项均分（只算已评分的，免测不计） */
export async function getItemAverages(
  batchId: string,
  gender: Gender
): Promise<Record<string, number>> {
  const rows = await prisma.batchResult.findMany({
    where: { batchId, grade: { not: "免测" }, student: { gender } },
    select: { itemScores: true },
  });

  const sum: Record<string, number> = {};
  const cnt: Record<string, number> = {};

  for (const row of rows) {
    const items = (row.itemScores as unknown as BreakdownRow[] | null) ?? [];
    for (const it of items) {
      if (it.score == null) continue;
      sum[it.code] = (sum[it.code] ?? 0) + it.score;
      cnt[it.code] = (cnt[it.code] ?? 0) + 1;
    }
  }

  const out: Record<string, number> = {};
  for (const code of Object.keys(sum)) {
    out[code] = sum[code] / cnt[code];
  }
  return out;
}

export interface HistoryPoint {
  label: string;
  value: number | null;
  batchId: string;
  grade: string | null;
}

/** 某个学生历次体测的总分（按测试日期升序，供折线图使用） */
export async function getStudentHistory(studentId: string): Promise<HistoryPoint[]> {
  const rows = await prisma.batchResult.findMany({
    where: { studentId },
    select: {
      totalScore: true,
      grade: true,
      batch: { select: { id: true, name: true, testDate: true } },
    },
    orderBy: { batch: { testDate: "asc" } },
  });

  return rows.map((r) => ({
    // 「2026 春季体测」压成「26 春」，X 轴放得下
    label: shortBatchName(r.batch.name),
    value: r.grade === "免测" ? null : r.totalScore,
    batchId: r.batch.id,
    grade: r.grade,
  }));
}

/** 班级历次均分（供班级趋势图使用） */
export async function getClassHistory(
  classId: string
): Promise<Array<{ label: string; value: number | null; batchId: string }>> {
  const batches = await prisma.batch.findMany({
    where: { classId },
    select: {
      id: true,
      name: true,
      testDate: true,
      results: { select: { totalScore: true, grade: true } },
    },
    orderBy: { testDate: "asc" },
  });

  return batches.map((b) => {
    const scored = b.results.filter((r) => r.grade !== "免测" && r.totalScore != null);
    const avg =
      scored.length > 0
        ? scored.reduce((s, r) => s + (r.totalScore ?? 0), 0) / scored.length
        : null;
    return { label: shortBatchName(b.name), value: avg, batchId: b.id };
  });
}

/** 「2026 春季体测」→「26 春」；认不出来的名字就原样截断 */
function shortBatchName(name: string): string {
  const m = name.match(/(\d{4})\s*年?\s*(春季|秋季|春|秋)/);
  if (m) return `${m[1].slice(2)}${m[2].slice(0, 1)}`;
  return name.length > 6 ? `${name.slice(0, 6)}…` : name;
}
