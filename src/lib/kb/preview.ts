/**
 * 共享知识库文档源文件预览构建与清洗工具：
 *  - PDF：返回受鉴权保护的文件流地址供浏览器 iframe / 新窗口预览
 *  - DOCX：mammoth 转语义化 HTML 后执行白名单标签清洗（零 XSS）
 *  - XLSX / CSV：按工作表提取二维表格矩阵（限制行列上限防止大表卡顿）
 *  - TXT / MD：读取 UTF-8 原文并标注长度截断状态
 */
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import type { KbExt } from "./types";

export const MAX_PREVIEW_CHARS = 200_000;
export const MAX_SHEET_ROWS = 200;
export const MAX_SHEET_COLS = 30;
export const MAX_SHEETS = 15;

export interface SheetPreview {
  name: string;
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

export type SourcePreview =
  | { kind: "pdf"; fileUrl: string }
  | { kind: "docx"; html: string; truncated: boolean }
  | { kind: "sheets"; sheets: SheetPreview[] }
  | { kind: "markdown"; text: string; truncated: boolean }
  | { kind: "text"; text: string; truncated: boolean }
  | { kind: "missing"; reason: string };

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "sub",
  "sup",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "blockquote",
  "pre",
  "code",
  "hr",
]);

const VOID_TAGS = new Set(["br", "hr"]);

/** 对 mammoth 转换出的 HTML 做严格白名单清洗：剥离危险标签、脚本和事件属性 */
export function sanitizeDocxHtml(rawHtml: string): string {
  const strippedDangerous = rawHtml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|form|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|form|link|meta|base)\b[^>]*\/?>/gi, "");

  return strippedDangerous.replace(/<\/?([a-zA-Z0-9]+)(\s+[^>]*)?>/g, (full, rawTag: string, rawAttrs = "") => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (full.startsWith("</")) return `</${tag}>`;

    let safeAttrs = "";
    if ((tag === "td" || tag === "th") && rawAttrs) {
      const colMatch = /\bcolspan\s*=\s*["']?(\d{1,2})["']?/i.exec(rawAttrs);
      const rowMatch = /\browspan\s*=\s*["']?(\d{1,2})["']?/i.exec(rawAttrs);
      if (colMatch) {
        const n = Math.min(50, Math.max(1, Number(colMatch[1])));
        safeAttrs += ` colspan="${n}"`;
      }
      if (rowMatch) {
        const n = Math.min(50, Math.max(1, Number(rowMatch[1])));
        safeAttrs += ` rowspan="${n}"`;
      }
    }

    if (VOID_TAGS.has(tag)) return `<${tag} />`;
    return `<${tag}${safeAttrs}>`;
  });
}

function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("text" in o) return String(o.text ?? "");
    if ("result" in o) return String(o.result ?? "");
    if ("richText" in o && Array.isArray(o.richText)) {
      return (o.richText as Array<{ text?: string }>).map((r) => r.text ?? "").join("");
    }
    return "";
  }
  return String(v);
}

/** RFC-4180 兼容 CSV 二维矩阵解析（支持引号内逗号与行列数裁剪） */
export function parseCsvRows(raw: string): { rows: string[][]; totalRows: number; truncated: boolean } {
  const src = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) allRows.push(row);

  const totalRows = allRows.length;
  let truncated = totalRows > MAX_SHEET_ROWS;
  const sliced = allRows.slice(0, MAX_SHEET_ROWS).map((r) => {
    if (r.length > MAX_SHEET_COLS) truncated = true;
    return r.slice(0, MAX_SHEET_COLS);
  });
  return { rows: sliced, totalRows, truncated };
}

/** 提取 Excel 工作簿各 Sheet 预览表格 */
export async function readXlsxPreview(absPath: string): Promise<SheetPreview[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(absPath);
  const sheets: SheetPreview[] = [];

  for (const ws of wb.worksheets) {
    if (sheets.length >= MAX_SHEETS) break;
    const rows: string[][] = [];
    let totalRows = 0;
    let truncated = false;
    let maxCols = 0;

    ws.eachRow({ includeEmpty: false }, (r) => {
      totalRows++;
      if (rows.length >= MAX_SHEET_ROWS) {
        truncated = true;
        return;
      }
      const values = (Array.isArray(r.values) ? r.values.slice(1) : []) as unknown[];
      if (values.length > MAX_SHEET_COLS) truncated = true;
      const cells = values.slice(0, MAX_SHEET_COLS).map((v) => cellToString(v).trim());
      if (cells.some((c) => c.length > 0)) {
        maxCols = Math.max(maxCols, cells.length);
        rows.push(cells);
      }
    });

    if (maxCols > 0) {
      for (const r of rows) {
        while (r.length < maxCols) r.push("");
      }
    }

    sheets.push({
      name: ws.name || `工作表 ${sheets.length + 1}`,
      rows,
      totalRows,
      truncated,
    });
  }

  return sheets;
}

/** 根据文件扩展名构造对应的源文件在线预览数据 */
export async function buildSourcePreview(
  docId: string,
  absPath: string | null,
  ext: KbExt | null
): Promise<SourcePreview> {
  if (!absPath) {
    return {
      kind: "missing",
      reason: "该文档为旧版上传（当时未保留原件），可直接查看「解析后文本」与「RAG 切片」。",
    };
  }
  if (!ext) {
    return { kind: "missing", reason: "暂不支持预览此文件格式，可尝试直接下载原件。" };
  }

  if (ext === "pdf") {
    return { kind: "pdf", fileUrl: `/api/kb/documents/${docId}/file` };
  }

  try {
    if (ext === "docx") {
      const result = await mammoth.convertToHtml({ path: absPath });
      const clean = sanitizeDocxHtml(result.value);
      const truncated = clean.length > MAX_PREVIEW_CHARS;
      return {
        kind: "docx",
        html: truncated ? clean.slice(0, MAX_PREVIEW_CHARS) : clean,
        truncated,
      };
    }

    if (ext === "xlsx") {
      const sheets = await readXlsxPreview(absPath);
      return { kind: "sheets", sheets };
    }

    const raw = await fs.readFile(absPath, "utf8");
    if (ext === "csv") {
      const parsed = parseCsvRows(raw);
      return {
        kind: "sheets",
        sheets: [{ name: "CSV 数据", ...parsed }],
      };
    }

    const truncated = raw.length > MAX_PREVIEW_CHARS;
    const text = truncated ? raw.slice(0, MAX_PREVIEW_CHARS) : raw;
    return ext === "md"
      ? { kind: "markdown", text, truncated }
      : { kind: "text", text, truncated };
  } catch (e) {
    return {
      kind: "missing",
      reason: `源文件预览生成失败：${e instanceof Error ? e.message.slice(0, 120) : "读取异常"}`,
    };
  }
}
