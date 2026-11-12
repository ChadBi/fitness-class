/**
 * 教师上传资料 → 纯文本。
 *
 * MVP 只支持 PDF / DOCX / TXT / MD / XLSX；不产生中间文件，解析结果直接写回
 * ExamMaterial.textContent，之后出题不必重复解析。纯 Node 逻辑，scripts 可直接 import。
 *
 * 为什么不选 pdfjs-dist：它的 worker 在 standalone 输出 + ARM64 容器里要额外处理，
 * unpdf 是同一个 PDF.js 内核的无 worker 封装，纯 JS 直接可用。
 */
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { MAX_MATERIAL_CHARS, type MaterialExt } from "./types";

export interface ParsedMaterial {
  text: string;
  charCount: number;
  /** 是否因超过 MAX_MATERIAL_CHARS 被截断 */
  truncated: boolean;
}

/** 压缩空行、去掉控制字符。中文按字符数处理，不按字节 */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 文件头粗验，防止把改名后的任意文件当 PDF/DOCX 存进来 */
export function validateMaterialHead(head: Uint8Array, ext: MaterialExt): boolean {
  // %PDF
  if (ext === "pdf") {
    return head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
  }
  // DOCX / XLSX 都是 zip：PK
  if (ext === "docx" || ext === "xlsx") {
    return head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
  }
  // 纯文本允许很短，交给内容本身判断
  return true;
}

async function readPdf(buf: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  // mergePages: true 走的是返回 string 的那个重载
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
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
      const cells = values.map(cellText).filter(Boolean);
      if (cells.length) lines.push(cells.join("\t"));
    });
  });
  return lines.join("\n");
}

/** 解析磁盘上的资料文件。任何格式失败都抛带前缀的 Error，由调用方写入 parseError */
export async function parseMaterial(absPath: string, ext: MaterialExt): Promise<ParsedMaterial> {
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

  const truncated = text.length > MAX_MATERIAL_CHARS;
  const finalText = truncated ? text.slice(0, MAX_MATERIAL_CHARS) : text;
  return { text: finalText, charCount: finalText.length, truncated };
}
