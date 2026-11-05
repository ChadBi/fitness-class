import ExcelJS from "exceljs";
import type { Grade } from "@prisma/client";
import { GENDER_FROM_LABEL, GRADE_FROM_LABEL } from "@/lib/standard";

export interface RowError {
  row: number;
  message: string;
}

export interface ParsedStudent {
  row: number;
  studentNo: string;
  name: string;
  gender: "M" | "F";
  grade: Grade;
}

export interface ParsedScore {
  row: number;
  studentNo: string;
  name: string;
  /** itemCode → 原始值字符串；空值不放入 */
  values: Record<string, string>;
}

/** 把任意单元格转成去空白的字符串 */
function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    // exceljs 的单元格值是多个联合类型，先经 unknown 再取字段
    const o = v as unknown as Record<string, unknown>;
    if ("text" in o) return String(o.text ?? "").trim();
    if ("richText" in o && Array.isArray(o.richText)) {
      return (o.richText as Array<{ text?: string }>).map((r) => r.text ?? "").join("").trim();
    }
    if ("result" in o) return String(o.result ?? "").trim();
  }
  return String(v).trim();
}

/** 表头归一化：去空格、全角括号内容、单位后缀，转小写 */
function normHeader(s: string): string {
  return s
    .replace(/[\s\u3000]/g, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[·・]/g, "")
    .toLowerCase();
}

/** 表头 → 字段 key 的别名表 */
const ALIASES: Record<string, string[]> = {
  studentNo: ["学号", "学籍号", "学生学号", "studentno", "id"],
  name: ["姓名", "名字", "学生姓名", "name"],
  gender: ["性别", "gender", "sex"],
  grade: ["年级", "grade"],
  height: ["身高", "height"],
  weight: ["体重", "weight"],
  vitalCapacity: ["肺活量", "vitalcapacity", "vc"],
  sprint50: ["50米", "50米跑", "50m", "sprint50"],
  sitAndReach: ["坐位体前屈", "体前屈", "sitandreach"],
  standingLongJump: ["立定跳远", "跳远", "standinglongjump"],
  pullUp: ["引体向上", "引体", "pullup"],
  sitUp60: ["仰卧起坐", "1分钟仰卧起坐", "situp60", "situp"],
  run1000: ["1000米", "1000米跑", "run1000"],
  run800: ["800米", "800米跑", "run800"],
};

/** 根据表头行建立 列序号 → 字段 key 的映射 */
function mapColumns(headerRow: ExcelJS.Row): Map<number, string> {
  const map = new Map<number, string>();
  headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
    const h = normHeader(cellText(cell));
    if (!h) return;
    for (const [key, aliases] of Object.entries(ALIASES)) {
      if (aliases.some((a) => h === normHeader(a) || h.startsWith(normHeader(a)))) {
        if (![...map.values()].includes(key)) map.set(col, key);
        break;
      }
    }
  });
  return map;
}

function getSheet(wb: ExcelJS.Workbook): ExcelJS.Worksheet {
  // 优先用第一张表；若第一张是「填写说明」则用下一张
  const sheets = wb.worksheets.filter((w) => w.name !== "填写说明");
  return sheets[0] ?? wb.worksheets[0];
}

export interface ParseResult<T> {
  rows: T[];
  errors: RowError[];
  /** 表头识别到的字段，便于提示用户缺了哪些列 */
  detected: string[];
}

/* ────────────────────── 学生名单 ────────────────────── */

export async function parseStudentSheet(buffer: ArrayBuffer): Promise<ParseResult<ParsedStudent>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = getSheet(wb);
  if (!ws) return { rows: [], errors: [{ row: 0, message: "找不到工作表" }], detected: [] };

  const cols = mapColumns(ws.getRow(1));
  const detected = [...cols.values()];
  const errors: RowError[] = [];

  if (!detected.includes("studentNo")) {
    return { rows: [], errors: [{ row: 1, message: "表头缺少「学号」列" }], detected };
  }
  if (!detected.includes("name")) {
    return { rows: [], errors: [{ row: 1, message: "表头缺少「姓名」列" }], detected };
  }

  const rows: ParsedStudent[] = [];
  const seen = new Set<string>();

  ws.eachRow({ includeEmpty: false }, (row, rowNo) => {
    if (rowNo === 1) return;
    const get = (key: string) => {
      for (const [col, k] of cols) if (k === key) return cellText(row.getCell(col));
      return "";
    };

    const studentNo = get("studentNo");
    const name = get("name");
    if (!studentNo && !name) return; // 空行跳过

    if (!studentNo) {
      errors.push({ row: rowNo, message: "学号为空" });
      return;
    }
    if (!name) {
      errors.push({ row: rowNo, message: `学号 ${studentNo} 姓名为空` });
      return;
    }
    if (seen.has(studentNo)) {
      errors.push({ row: rowNo, message: `学号 ${studentNo} 在文件中重复` });
      return;
    }

    const genderRaw = get("gender");
    const gender = GENDER_FROM_LABEL[genderRaw];
    if (!gender) {
      errors.push({ row: rowNo, message: `学号 ${studentNo} 性别「${genderRaw || "空"}」无法识别，应为男/女` });
      return;
    }

    const gradeRaw = get("grade");
    const grade = GRADE_FROM_LABEL[gradeRaw];
    if (!grade) {
      errors.push({
        row: rowNo,
        message: `学号 ${studentNo} 年级「${gradeRaw || "空"}」无法识别，应为大一/大二/大三/大四`,
      });
      return;
    }

    seen.add(studentNo);
    rows.push({ row: rowNo, studentNo, name, gender, grade });
  });

  return { rows, errors, detected };
}

/* ────────────────────── 成绩 ────────────────────── */

const SCORE_KEYS = [
  "height",
  "weight",
  "vitalCapacity",
  "sprint50",
  "sitAndReach",
  "standingLongJump",
  "pullUp",
  "sitUp60",
  "run1000",
  "run800",
] as const;

export async function parseScoreSheet(buffer: ArrayBuffer): Promise<ParseResult<ParsedScore>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = getSheet(wb);
  if (!ws) return { rows: [], errors: [{ row: 0, message: "找不到工作表" }], detected: [] };

  const cols = mapColumns(ws.getRow(1));
  const detected = [...cols.values()];
  const errors: RowError[] = [];

  if (!detected.includes("studentNo")) {
    return { rows: [], errors: [{ row: 1, message: "表头缺少「学号」列" }], detected };
  }
  const hasAnyItem = SCORE_KEYS.some((k) => detected.includes(k));
  if (!hasAnyItem) {
    return { rows: [], errors: [{ row: 1, message: "表头里没有识别到任何成绩列" }], detected };
  }

  const rows: ParsedScore[] = [];
  const seen = new Set<string>();

  ws.eachRow({ includeEmpty: false }, (row, rowNo) => {
    if (rowNo === 1) return;
    const get = (key: string) => {
      for (const [col, k] of cols) if (k === key) return cellText(row.getCell(col));
      return "";
    };

    const studentNo = get("studentNo");
    if (!studentNo) return;

    if (seen.has(studentNo)) {
      errors.push({ row: rowNo, message: `学号 ${studentNo} 在文件中重复` });
      return;
    }

    const values: Record<string, string> = {};
    for (const key of SCORE_KEYS) {
      const v = get(key);
      if (v !== "") values[key] = v;
    }

    if (Object.keys(values).length === 0) {
      errors.push({ row: rowNo, message: `学号 ${studentNo} 没有任何成绩` });
      return;
    }

    seen.add(studentNo);
    rows.push({ row: rowNo, studentNo, name: get("name"), values });
  });

  return { rows, errors, detected };
}
