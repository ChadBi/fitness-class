/** 评分引擎类型声明（实现见 engine.mjs，纯 JS 以便测试脚本直接运行） */

export type Gender = "M" | "F";
export type Grade = "大一" | "大二" | "大三" | "大四";
export type GradeGroup = "Y1_Y2" | "Y3_Y4";
export type Direction = "HIGH" | "LOW" | "RANGE";
export type ItemType = "NUM" | "TIME" | "BMI";

export interface ItemMeta {
  name: string;
  unit: string;
  type: ItemType;
  direction: Direction;
  weight: number;
  gender: "ALL" | Gender;
}

export interface Standard {
  standard: string;
  version: string;
  scope: string;
  source: Record<string, string>;
  gradeMap: Record<Grade, GradeGroup>;
  gradeGroups: Record<GradeGroup, string>;
  levels: number[];
  items: Record<string, ItemMeta>;
  bmi: Record<Gender, Array<{ label: string; score: number; min?: number; max?: number }>>;
  thresholds: Record<
    string,
    Partial<Record<Gender, Partial<Record<GradeGroup, number[]>>>>
  >;
  bonus: Record<
    string,
    { rule: "EXCEED_COUNT" | "FASTER_SECONDS"; cap: number; gender: Gender; table: number[][] }
  >;
  gradeBands: Array<{ grade: string; min: number }>;
  maxTotal: number;
}

export interface ItemScore {
  score: number;
  raw: number | null;
  band: string;
}

export interface BreakdownRow {
  code: string;
  name: string;
  weight: number;
  raw?: number | null;
  score: number | null;
  weighted: number;
  bonus?: number;
  band?: string;
  missing?: boolean;
}

export interface StudentResult {
  isExempt: boolean;
  standardScore: number | null;
  bonusScore: number | null;
  totalScore: number | null;
  grade: string;
  breakdown: BreakdownRow[];
}

export function parseRaw(value: unknown, type: ItemType): number | null;

export function scoreBMI(
  standard: Standard,
  gender: Gender,
  heightCm?: number | null,
  weightKg?: number | null
): { bmi: number; score: number; label: string } | null;

export function scoreItem(
  standard: Standard,
  args: {
    itemCode: string;
    gender: Gender;
    grade: Grade;
    rawValue?: unknown;
    heightCm?: number | null;
    weightKg?: number | null;
  }
): ItemScore | null;

export function scoreBonus(
  standard: Standard,
  args: { itemCode: string; gender: Gender; grade: Grade; rawValue?: unknown }
): number;

export function gradeOf(standard: Standard, total: number): string;

export function scoreStudent(
  standard: Standard,
  args: {
    gender: Gender;
    grade: Grade;
    heightCm?: number | null;
    weightKg?: number | null;
    items?: Record<string, unknown>;
    isExempt?: boolean;
  }
): StudentResult;
