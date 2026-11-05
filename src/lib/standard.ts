import standardJson from "../../data/standard/university-2014.json";
import type { Standard, Grade as EngineGrade, Gender as EngineGender } from "./scoring/engine.mjs";
import type { Grade, Gender } from "@prisma/client";

/**
 * 国标数据以 JSON 文件为准（data/standard/university-2014.json），
 * 不进数据库：改版时只换 JSON，业务代码不动。
 */
export const STANDARD = standardJson as unknown as Standard;

export const STANDARD_VERSION = STANDARD.version;

/** Prisma 枚举 → 引擎用的中文年级 */
export const GRADE_LABEL: Record<Grade, EngineGrade> = {
  FRESHMAN: "大一",
  SOPHOMORE: "大二",
  JUNIOR: "大三",
  SENIOR: "大四",
};

/** 中文年级 → Prisma 枚举（导入 Excel 时用） */
export const GRADE_FROM_LABEL: Record<string, Grade> = {
  大一: "FRESHMAN",
  大二: "SOPHOMORE",
  大三: "JUNIOR",
  大四: "SENIOR",
  一年级: "FRESHMAN",
  二年级: "SOPHOMORE",
  三年级: "JUNIOR",
  四年级: "SENIOR",
};

export const GENDER_FROM_LABEL: Record<string, Gender> = {
  男: "M",
  女: "F",
  M: "M",
  F: "F",
  m: "M",
  f: "F",
};

export const GRADE_ORDER: Grade[] = ["FRESHMAN", "SOPHOMORE", "JUNIOR", "SENIOR"];

/** 某性别要测哪些项目（不含 BMI，BMI 由身高体重实时算） */
export function itemsFor(gender: Gender): string[] {
  return Object.entries(STANDARD.items)
    .filter(([, meta]) => meta.gender === "ALL" || meta.gender === gender)
    .filter(([, meta]) => meta.type !== "BMI")
    .map(([code]) => code);
}

/** 全部项目（含 BMI），用于展示 */
export function allItemsFor(gender: Gender) {
  return Object.entries(STANDARD.items)
    .filter(([, meta]) => meta.gender === "ALL" || meta.gender === gender)
    .map(([code, meta]) => ({ code, ...meta }));
}

export function itemName(code: string): string {
  return STANDARD.items[code]?.name ?? code;
}

export const GRADE_COLOR: Record<string, string> = {
  优秀: "text-grade-excellent",
  良好: "text-grade-good",
  及格: "text-grade-pass",
  不及格: "text-grade-fail",
  免测: "text-sub",
};

export type { EngineGender };
