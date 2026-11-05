import type { Gender, Grade } from "@prisma/client";
import { STANDARD, GRADE_LABEL } from "./standard";
import { scoreStudent, type StudentResult } from "./scoring/engine.mjs";

export type { StudentResult, BreakdownRow, ItemScore } from "./scoring/engine.mjs";

/** 身高体重的 itemCode —— 参与 BMI 计算，但不是评分项目 */
export const HEIGHT_CODE = "height";
export const WEIGHT_CODE = "weight";

/** 录入页要展示的测量项（不含分，纯数值） */
export const MEASURE_FIELDS = [
  { code: HEIGHT_CODE, name: "身高", unit: "cm" },
  { code: WEIGHT_CODE, name: "体重", unit: "kg" },
] as const;

export interface RawRecord {
  itemCode: string;
  rawValue: string;
  isExempt: boolean;
}

export interface SplitResult {
  heightCm: number | null;
  weightKg: number | null;
  items: Record<string, string>;
  isExempt: boolean;
}

/** 把一堆 ScoreRecord 拆成「身高体重」与「评分项目」 */
export function splitRecords(records: RawRecord[]): SplitResult {
  let heightCm: number | null = null;
  let weightKg: number | null = null;
  let isExempt = false;
  const items: Record<string, string> = {};

  for (const r of records) {
    if (r.isExempt) isExempt = true;
    // __ 开头是内部占位记录（如免测标记），不是评分项目
    if (r.itemCode.startsWith("__")) continue;
    if (r.itemCode === HEIGHT_CODE) heightCm = Number(r.rawValue) || null;
    else if (r.itemCode === WEIGHT_CODE) weightKg = Number(r.rawValue) || null;
    else items[r.itemCode] = r.rawValue;
  }
  return { heightCm, weightKg, items, isExempt };
}

/** 用当前标准算一个学生 */
export function computeFor(
  gender: Gender,
  grade: Grade,
  records: RawRecord[]
): StudentResult {
  const { heightCm, weightKg, items, isExempt } = splitRecords(records);
  return scoreStudent(STANDARD, {
    gender,
    grade: GRADE_LABEL[grade],
    heightCm,
    weightKg,
    items,
    isExempt,
  });
}

/** 等级 → 配色 class（Tailwind 需要静态类名，不能用模板拼接） */
export function gradeTextClass(grade: string | null | undefined): string {
  switch (grade) {
    case "优秀":
      return "text-grade-excellent";
    case "良好":
      return "text-grade-good";
    case "及格":
      return "text-grade-pass";
    case "不及格":
      return "text-grade-fail";
    default:
      return "text-sub";
  }
}

export function gradeBadgeClass(grade: string | null | undefined): string {
  switch (grade) {
    case "优秀":
      return "bg-grade-soft-excellent text-grade-excellent border-grade-line-excellent";
    case "良好":
      return "bg-grade-soft-good text-grade-good border-grade-line-good";
    case "及格":
      return "bg-grade-soft-pass text-grade-pass border-grade-line-pass";
    case "不及格":
      return "bg-grade-soft-fail text-grade-fail border-grade-line-fail";
    default:
      return "bg-slate-50 text-sub border-line";
  }
}
