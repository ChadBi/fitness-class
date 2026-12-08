/**
 * 知识库文档解析：PDF / DOCX / XLSX / CSV / TXT / MD → 清洗后的纯文本。
 *
 * 解析结果全文写入 KbDocument.textContent，同时服务：
 *  1. 随堂考试 AI 出题（按 12,000 字大块读取）
 *  2. 智能体 RAG（按 500–800 字切片并向量化）
 */
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import type { KbExt } from "./types";

export interface ParsedKbDocument {
  text: string;
  charCount: number;
  /** 全文入库，恒为 false；保留字段兼容考试模块既有调用方 */
  truncated: boolean;
}

/** 压缩空行、去掉控制字符。中文按字符数处理，不按字节 */
export function cleanText(raw: string): string {
  return raw
    .replace(/\uFEFF/g, "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 文件头粗验，防止把改名后的任意文件当 PDF/DOCX/XLSX 存进来 */
export function validateKbHead(head: Uint8Array, ext: KbExt): boolean {
  if (ext === "pdf") {
    return head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
  }
  if (ext === "docx" || ext === "xlsx") {
    return head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
  }
  return true;
}

async function readPdf(buf: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  if (Array.isArray(text)) {
    const pages = text.map((p) => p.trim()).filter(Boolean);
    if (pages.length <= 1) return pages[0] ?? "";
    return pages.map((p, idx) => `## 第 ${idx + 1} 页\n${p}`).join("\n\n");
  }
  return String(text ?? "");
}

/** 传 path 让 mammoth 自己读盘：避开 Node 22 泛型 Buffer 与它自带 d.ts 的不兼容 */
async function readDocx(absPath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: absPath });
  return result.value;
}

function cellText(v: unknown): string {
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

/** 同样用 path 读盘，避开 exceljs d.ts 里的 Buffer 类型冲突 */
async function readXlsx(absPath: string): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(absPath);
  const lines: string[] = [];
  wb.eachSheet((ws) => {
    lines.push(`## ${ws.name}`);
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = (Array.isArray(row.values) ? row.values.slice(1) : []) as unknown[];
      const cells = values.map((v) => cellText(v).trim()).filter(Boolean);
      if (cells.length) lines.push(cells.join("\t"));
    });
  });
  return lines.join("\n");
}

/** RFC-4180 兼容 CSV 解析，保留表头与列对齐（输出制表符分隔文本） */
export function parseCsvText(raw: string): string {
  const src = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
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
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length === 0) return "";
  return ["## CSV 数据", ...rows.map((r) => r.filter(Boolean).join("\t"))].join("\n");
}

/** 解析磁盘上的知识库文档。任何格式失败都抛带前缀的 Error */
export async function parseKbFile(absPath: string, ext: KbExt): Promise<ParsedKbDocument> {
  const buf = await fs.readFile(absPath);
  let raw: string;
  try {
    switch (ext) {
      case "pdf":
        raw = await readPdf(buf);
        break;
      case "docx":
        raw = await readDocx(absPath);
        break;
      case "xlsx":
        raw = await readXlsx(absPath);
        break;
      case "csv":
        raw = parseCsvText(buf.toString("utf8"));
        break;
      case "txt":
      case "md":
        raw = buf.toString("utf8");
        break;
    }
  } catch (e) {
    const why = e instanceof Error ? e.message.slice(0, 200) : String(e);
    throw new Error(`${ext.toUpperCase()} 解析失败：${why}`);
  }

  const text = cleanText(raw);
  if (!text) {
    throw new Error("没有提取到文字，可能是扫描件、空文件或加密文档");
  }

  return { text, charCount: text.length, truncated: false };
}
