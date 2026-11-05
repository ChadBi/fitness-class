import { prisma } from "@/lib/db";
import { STANDARD } from "@/lib/standard";
import type { BreakdownRow } from "@/lib/items";

export const PASS_LINE = 60;
export const GOOD_LINE = 80;
/** 江南大学「三好学生」等评选要求体测 ≥ 80 分 */
export const HONOR_LINE = 80;

export interface ItemStat {
  code: string;
  name: string;
  gender: "M" | "F";
  avgScore: number;
  failCount: number;
  failRate: number;
  /** 有效样本数，聚合跨性别数据时用来加权 */
  count: number;
}

/** 雷达图的一根轴：班级在该维度上的平均得分 */
export interface RadarDim {
  label: string;
  value: number | null;
}

/** 总分分数段分布 */
export interface ScoreBand {
  label: string;
  count: number;
}

/** 男女分项对比（只取男女共有的项目） */
export interface GenderCompareRow {
  name: string;
  male: number | null;
  female: number | null;
}

export interface FocusStudent {
  id: string;
  studentNo: string;
  name: string;
  gender: "M" | "F";
  total: number | null;
  grade: string;
  issues: string[];
  severity: number;
}


/* ───────────── 体质画像雷达 ───────────── */

/**
 * 七根轴。力量项和耐力项男女项目不同，合并成一根轴展示，
 * 标签直接写实际项目名，避免「力量项」这种看不懂的概括。
 */
export const RADAR_AXES: Array<{ label: string; codes: string[] }> = [
  { label: "BMI", codes: ["bmi"] },
  { label: "肺活量", codes: ["vitalCapacity"] },
  { label: "50 米", codes: ["sprint50"] },
  { label: "体前屈", codes: ["sitAndReach"] },
  { label: "立定跳远", codes: ["standingLongJump"] },
  { label: "引体/仰卧", codes: ["pullUp", "sitUp60"] },
  { label: "1000/800m", codes: ["run1000", "run800"] },
];

/** 从一批成绩记录里聚合出七维雷达（按样本数加权，免测不计） */
export function radarFromResults(
  results: Array<{ grade: string | null; itemScores: unknown }>
): RadarDim[] {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const r of results) {
    if (r.grade === "免测") continue;
    const rows = (r.itemScores as unknown as BreakdownRow[] | null) ?? [];
    for (const row of rows) {
      if (row.score == null) continue;
      const a = acc.get(row.code) ?? { sum: 0, n: 0 };
      a.sum += row.score;
      a.n++;
      acc.set(row.code, a);
    }
  }

  return RADAR_AXES.map((ax) => {
    let sum = 0;
    let n = 0;
    for (const code of ax.codes) {
      const a = acc.get(code);
      if (a) {
        sum += a.sum;
        n += a.n;
      }
    }
    return { label: ax.label, value: n > 0 ? sum / n : null };
  });
}

/**
 * 批量算多个批次的雷达，用于「历次批次叠加」和「班级对比」。
 * 一次查询取回全部批次的结果，避免按批次循环查库。
 */
export async function computeRadarForBatches(
  batchIds: string[]
): Promise<Map<string, RadarDim[]>> {
  const ids = [...new Set(batchIds)].filter(Boolean);
  const out = new Map<string, RadarDim[]>();
  if (ids.length === 0) return out;

  const results = await prisma.batchResult.findMany({
    where: { batchId: { in: ids } },
    select: { batchId: true, grade: true, itemScores: true },
  });

  for (const id of ids) {
    out.set(
      id,
      radarFromResults(results.filter((r) => r.batchId === id))
    );
  }
  return out;
}

export interface ClassInsight {
  totalStudents: number;
  tested: number;
  exempt: number;
  avg: number | null;
  avgStandard: number | null;
  avgBonus: number | null;
  passRate: number | null;
  excellentRate: number | null;
  honorRate: number | null;
  distribution: Record<"优秀" | "良好" | "及格" | "不及格", number>;
  itemStats: ItemStat[];
  weakItems: ItemStat[];
  /** 班级体质画像：7 个维度 */
  radar: RadarDim[];
  /** 总分分数段分布 */
  bands: ScoreBand[];
  /** 男女在共有项目上的均分对比 */
  genderCompare: GenderCompareRow[];
  focus: FocusStudent[];
  honorGap: FocusStudent[];
  prev: { name: string; avg: number | null; tested: number } | null;
  delta: { improved: number; declined: number; same: number } | null;
}

export async function getClassInsight(
  classId: string,
  batchId: string,
  opts: {
    /**
     * 上一批次。调用方（班级总览）本来就已经把全部批次查出来了，
     * 直接传进来可以省掉「先查当前批次日期、再查上一批次」两次往返。
     * 传 undefined 表示让本函数自己查；传 null 表示没有上一批次。
     */
    prevBatch?: { id: string; name: string } | null;
  } = {}
): Promise<ClassInsight> {
  const [students, results, batch] = await Promise.all([
    prisma.student.findMany({
      where: { classId, status: "ACTIVE" },
      select: { id: true, studentNo: true, name: true, gender: true },
      orderBy: { studentNo: "asc" },
    }),
    prisma.batchResult.findMany({ where: { batchId } }),
    prisma.batch.findUnique({ where: { id: batchId }, select: { testDate: true, name: true } }),
  ]);

  const byStudent = new Map(results.map((r) => [r.studentId, r]));
  const studentMap = new Map(students.map((s) => [s.id, s]));

  const graded = results.filter((r) => r.grade !== "免测" && r.totalScore != null);
  const tested = graded.length;
  const exempt = results.filter((r) => r.grade === "免测").length;

  const avg =
    tested > 0 ? graded.reduce((a, r) => a + (r.totalScore ?? 0), 0) / tested : null;
  const avgStandard =
    tested > 0 ? graded.reduce((a, r) => a + (r.standardScore ?? 0), 0) / tested : null;
  const avgBonus =
    tested > 0 ? graded.reduce((a, r) => a + (r.bonusScore ?? 0), 0) / tested : null;

  const distribution = { 优秀: 0, 良好: 0, 及格: 0, 不及格: 0 } as ClassInsight["distribution"];
  for (const r of graded) {
    if (r.grade && r.grade in distribution) {
      distribution[r.grade as keyof typeof distribution]++;
    }
  }

  const passCount = tested - distribution["不及格"];
  const passRate = tested > 0 ? passCount / tested : null;
  const excellentRate = tested > 0 ? distribution["优秀"] / tested : null;
  const honorRate = tested > 0 ? (graded.filter((r) => (r.totalScore ?? 0) >= HONOR_LINE).length / tested) : null;

  /* ── 分项统计（男女分开，因为项目不同） ── */
  const acc = new Map<string, { sum: number; n: number; fail: number }>();
  for (const r of graded) {
    const rows = (r.itemScores as unknown as BreakdownRow[] | null) ?? [];
    const stu = studentMap.get(r.studentId);
    if (!stu) continue;
    for (const row of rows) {
      if (row.score == null) continue;
      const key = `${row.code}|${stu.gender}`;
      const a = acc.get(key) ?? { sum: 0, n: 0, fail: 0 };
      a.sum += row.score;
      a.n++;
      if (row.score < PASS_LINE) a.fail++;
      acc.set(key, a);
    }
  }

  const itemStats: ItemStat[] = [...acc.entries()].map(([key, a]) => {
    const [code, gender] = key.split("|") as [string, "M" | "F"];
    return {
      code,
      name: STANDARD.items[code]?.name ?? code,
      gender,
      avgScore: a.sum / a.n,
      failCount: a.fail,
      failRate: a.fail / a.n,
      count: a.n,
    };
  });

  /**
   * 薄弱项：男女各取平均分最低的 2 项。
   * 男女项目不同，混在一起排序会让一方的项目整体消失
   * （实测某班前 4 名里 3 个都是男生项，女生仰卧起坐被挤掉了）。
   */
  const male = itemStats.filter((i) => i.gender === "M").sort((a, b) => a.avgScore - b.avgScore);
  const female = itemStats.filter((i) => i.gender === "F").sort((a, b) => a.avgScore - b.avgScore);
  const weakItems = [...male.slice(0, 2), ...female.slice(0, 2)].sort(
    (a, b) => a.avgScore - b.avgScore
  );

  /* ── 班级体质画像 ── */

  const radar: RadarDim[] = radarFromResults(graded);

  // 分数段：按总分切 5 段，比等级分布更能看出「整体是压线还是拔尖」
  const bandDefs = [
    { label: "60 以下", test: (v: number) => v < 60 },
    { label: "60–69", test: (v: number) => v >= 60 && v < 70 },
    { label: "70–79", test: (v: number) => v >= 70 && v < 80 },
    { label: "80–89", test: (v: number) => v >= 80 && v < 90 },
    { label: "90 以上", test: (v: number) => v >= 90 },
  ];
  const bands: ScoreBand[] = bandDefs.map((b) => ({
    label: b.label,
    count: graded.filter((r) => b.test(r.totalScore ?? 0)).length,
  }));

  // 男女对比只做共有项目，否则一边永远缺一根柱子。
  // 用短名：五个完整中文项目名挤在 340px 的图里会重叠
  const SHARED = ["bmi", "vitalCapacity", "sprint50", "sitAndReach", "standingLongJump"];
  const SHORT: Record<string, string> = {
    bmi: "BMI",
    vitalCapacity: "肺活量",
    sprint50: "50 米",
    sitAndReach: "体前屈",
    standingLongJump: "跳远",
  };
  const genderCompare: GenderCompareRow[] = SHARED.map((code) => {
    const m = itemStats.find((i) => i.code === code && i.gender === "M");
    const f = itemStats.find((i) => i.code === code && i.gender === "F");
    return {
      name: SHORT[code] ?? STANDARD.items[code]?.name ?? code,
      male: m?.avgScore ?? null,
      female: f?.avgScore ?? null,
    };
  });

  /* ── 重点关注 ── */
  const focus: FocusStudent[] = [];
  const honorGap: FocusStudent[] = [];

  for (const r of graded) {
    const stu = studentMap.get(r.studentId);
    if (!stu) continue;
    const rows = (r.itemScores as unknown as BreakdownRow[] | null) ?? [];
    const issues: string[] = [];
    let severity = 0;

    const total = r.totalScore ?? 0;
    if (total < PASS_LINE) {
      issues.push(`总分 ${total.toFixed(1)} 未及格`);
      severity += 100 - total;
    }

    const failed = rows.filter((x) => x.score != null && x.score < PASS_LINE);
    if (failed.length > 0) {
      issues.push(`${failed.map((f) => f.name).join("、")} 单项不及格`);
      severity += failed.length * 15;
    }

    const bmi = rows.find((x) => x.code === "bmi");
    if (bmi && bmi.band && bmi.band !== "正常") {
      issues.push(`BMI ${bmi.band}（${bmi.raw}）`);
      severity += 10;
    }

    if (issues.length > 0) {
      focus.push({
        id: stu.id,
        studentNo: stu.studentNo,
        name: stu.name,
        gender: stu.gender,
        total: r.totalScore,
        grade: r.grade ?? "",
        issues,
        severity,
      });
    } else if (total >= PASS_LINE && total < HONOR_LINE) {
      honorGap.push({
        id: stu.id,
        studentNo: stu.studentNo,
        name: stu.name,
        gender: stu.gender,
        total: r.totalScore,
        grade: r.grade ?? "",
        issues: [`距评优线 80 分还差 ${(HONOR_LINE - total).toFixed(1)} 分`],
        severity: HONOR_LINE - total,
      });
    }
  }

  focus.sort((a, b) => b.severity - a.severity);
  honorGap.sort((a, b) => a.severity - b.severity);

  /* ── 与上一批次对比 ── */
  let prev: ClassInsight["prev"] = null;
  let delta: ClassInsight["delta"] = null;

  if (batch) {
    // 调用方给了就直接用，没给才回查（老调用方保持兼容）
    const prevBatch =
      opts.prevBatch !== undefined
        ? opts.prevBatch
        : await prisma.batch.findFirst({
            where: { classId, testDate: { lt: batch.testDate }, status: { not: "ARCHIVED" } },
            orderBy: { testDate: "desc" },
            select: { id: true, name: true },
          });

    if (prevBatch) {
      const prevResults = await prisma.batchResult.findMany({
        where: { batchId: prevBatch.id, grade: { not: "免测" }, totalScore: { not: null } },
        select: { studentId: true, totalScore: true },
      });
      const prevMap = new Map(prevResults.map((r) => [r.studentId, r.totalScore ?? 0]));
      const prevAvg =
        prevResults.length > 0
          ? prevResults.reduce((a, r) => a + (r.totalScore ?? 0), 0) / prevResults.length
          : null;

      prev = { name: prevBatch.name, avg: prevAvg, tested: prevResults.length };

      let improved = 0;
      let declined = 0;
      let same = 0;
      for (const r of graded) {
        const p = prevMap.get(r.studentId);
        if (p == null) continue;
        const d = (r.totalScore ?? 0) - p;
        if (d > 0.5) improved++;
        else if (d < -0.5) declined++;
        else same++;
      }
      delta = { improved, declined, same };
    }
  }

  return {
    totalStudents: students.length,
    tested,
    exempt,
    avg,
    avgStandard,
    avgBonus,
    passRate,
    excellentRate,
    honorRate,
    distribution,
    itemStats,
    weakItems,
    radar,
    bands,
    genderCompare,
    focus,
    honorGap,
    prev,
    delta,
  };
}
