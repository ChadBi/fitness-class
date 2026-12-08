/**
 * 轻量、无依赖、防 XSS 的 Markdown 解析器，用于智能体流式与历史回复渲染：
 *  - 块级：标题（H1–H4）、段落、GFM 管道表格（含对齐）、有序/无序及嵌套列表、引用块、围栏代码块（容忍流式未闭合）、分割线
 *  - 行内：行内代码、粗斜体、粗体、斜体、删除线、安全链接、知识库引用角标 [n]
 */

export type TableAlign = "left" | "center" | "right";

export type InlineToken =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "boldItalic"; children: InlineToken[] }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "strike"; children: InlineToken[] }
  | { type: "link"; label: string; href: string }
  | { type: "citation"; index: number };

export interface MarkdownListItem {
  text: string;
  children: Array<{ text: string; ordered: boolean }>;
}

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "code"; lang: string; code: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "hr" }
  | { type: "list"; ordered: boolean; items: MarkdownListItem[] }
  | {
      type: "table";
      headers: string[];
      alignments: TableAlign[];
      rows: string[][];
    };

/** 仅允许 https/http 或站内绝对路径（排除 // 协议相对路径及 javascript:/data:） */
export function isSafeHref(raw: string): boolean {
  const href = raw.trim();
  if (!href) return false;
  // 拦截控制字符与空白绕过
  for (let i = 0; i < href.length; i++) {
    const code = href.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  if (href.startsWith("/") && !href.startsWith("//")) {
    return true;
  }
  try {
    const u = new URL(href);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function splitTableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);

  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(line: string): TableAlign[] | null {
  if (!line.includes("|")) return null;
  const rawCells = splitTableCells(line);
  if (rawCells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of rawCells) {
    const c = cell.trim();
    if (!/^:?-{3,}:?$/.test(c)) return null;
    if (c.startsWith(":") && c.endsWith(":")) aligns.push("center");
    else if (c.endsWith(":")) aligns.push("right");
    else aligns.push("left");
  }
  return aligns;
}

const RE_FENCE = /^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)\s*$/;
const RE_HEADING = /^ {0,3}(#{1,4})\s+(.+?)\s*$/;
const RE_HR = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const RE_BLOCKQUOTE = /^ {0,3}>\s?(.*)$/;
const RE_UNORDERED = /^( *)[-*+•]\s+(.+)$/;
const RE_ORDERED = /^( *)(\d{1,3})[.)]\s+(.+)$/;

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx] ?? "";
  if (RE_FENCE.test(line)) return true;
  if (RE_HEADING.test(line)) return true;
  if (RE_HR.test(line)) return true;
  if (RE_BLOCKQUOTE.test(line)) return true;
  if (RE_UNORDERED.test(line) || RE_ORDERED.test(line)) return true;
  if (line.includes("|") && idx + 1 < lines.length && parseTableAlignments(lines[idx + 1]!) !== null) {
    return true;
  }
  return false;
}

/** 块级 Markdown 解析 */
export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const normalized = input.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return [];
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    // 1. 围栏代码块（支持未闭合流式输出）
    const fenceMatch = RE_FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const fenceChar = marker[0]!;
      const fenceLen = marker.length;
      const lang = fenceMatch[2] ?? "";
      i++;
      const codeLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!;
        const trimmed = cur.trim();
        if (
          trimmed.length >= fenceLen &&
          trimmed[0] === fenceChar &&
          new RegExp(`^${fenceChar}{${fenceLen},}$`).test(trimmed)
        ) {
          i++;
          break;
        }
        codeLines.push(cur);
        i++;
      }
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // 2. 分割线（放在无序列表 `*` 之前判别）
    if (RE_HR.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // 3. 标题 H1-H4
    const headMatch = RE_HEADING.exec(line);
    if (headMatch) {
      const level = headMatch[1]!.length as 1 | 2 | 3 | 4;
      const text = headMatch[2]!.replace(/\s+#+$/, "").trim();
      blocks.push({ type: "heading", level, text });
      i++;
      continue;
    }

    // 4. GFM 管道表格
    if (line.includes("|") && i + 1 < lines.length) {
      const aligns = parseTableAlignments(lines[i + 1]!);
      if (aligns) {
        const headers = splitTableCells(line);
        const colCount = Math.max(headers.length, aligns.length);
        while (headers.length < colCount) headers.push("");
        while (aligns.length < colCount) aligns.push("left");

        i += 2;
        const rows: string[][] = [];
        while (i < lines.length) {
          const rLine = lines[i]!;
          if (!rLine.trim() || !rLine.includes("|")) break;
          if (RE_FENCE.test(rLine) || RE_HEADING.test(rLine)) break;
          const cells = splitTableCells(rLine);
          while (cells.length < colCount) cells.push("");
          rows.push(cells.slice(0, colCount));
          i++;
        }
        blocks.push({
          type: "table",
          headers: headers.slice(0, colCount),
          alignments: aligns.slice(0, colCount),
          rows,
        });
        continue;
      }
    }

    // 5. 引用块
    if (RE_BLOCKQUOTE.test(line)) {
      const qLines: string[] = [];
      while (i < lines.length) {
        const m = RE_BLOCKQUOTE.exec(lines[i]!);
        if (!m) break;
        qLines.push(m[1] ?? "");
        i++;
      }
      blocks.push({ type: "blockquote", lines: qLines });
      continue;
    }

    // 6. 有序 / 无序列表（支持 2+ 空格缩进子项）
    const uStart = RE_UNORDERED.exec(line);
    const oStart = uStart ? null : RE_ORDERED.exec(line);
    if (uStart || oStart) {
      const ordered = Boolean(oStart);
      const baseIndent = (uStart ?? oStart)![1]!.length;
      const items: MarkdownListItem[] = [];

      while (i < lines.length) {
        const cur = lines[i]!;
        if (!cur.trim()) break;
        const um = RE_UNORDERED.exec(cur);
        const om = RE_ORDERED.exec(cur);
        const m = um ?? om;
        if (m) {
          const indent = m[1]!.length;
          const itemOrdered = Boolean(om);
          const itemText = (um ? um[2] : om![3])!.trim();
          if (indent >= baseIndent + 2 && items.length > 0) {
            items[items.length - 1]!.children.push({ text: itemText, ordered: itemOrdered });
            i++;
            continue;
          }
          if (itemOrdered === ordered) {
            items.push({ text: itemText, children: [] });
            i++;
            continue;
          }
          break;
        }
        // 允许缩进续行归入上一条列表项
        const leadSpaces = cur.length - cur.trimStart().length;
        if (leadSpaces >= baseIndent + 2 && items.length > 0 && !isBlockStarter(lines, i)) {
          items[items.length - 1]!.text += ` ${cur.trim()}`;
          i++;
          continue;
        }
        break;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // 7. 普通段落
    const pLines: string[] = [line.trimEnd()];
    i++;
    while (i < lines.length) {
      const next = lines[i]!;
      if (!next.trim() || isBlockStarter(lines, i)) break;
      pLines.push(next.trimEnd());
      i++;
    }
    blocks.push({ type: "paragraph", lines: pLines });
  }

  return blocks;
}

function pushText(out: InlineToken[], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    out.push({ type: "text", text });
  }
}

/** 从 start 起查找匹配的分隔符，要求结束符前不能直接是空白，且不得跨为空 */
function findClosing(src: string, start: number, delim: string): number {
  let idx = start;
  while (idx < src.length) {
    const pos = src.indexOf(delim, idx);
    if (pos === -1) return -1;
    if (pos === start) return -1;
    if (src[pos - 1] === "\\") {
      idx = pos + 1;
      continue;
    }
    if (src[pos - 1] === " " || src[pos - 1] === "\t") {
      idx = pos + 1;
      continue;
    }
    return pos;
  }
  return -1;
}

/** 行内 Markdown 解析（带深度上限防止递归失控） */
export function parseInlineMarkdown(text: string, depth = 0): InlineToken[] {
  if (!text) return [];
  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    // 1. 反斜杠转义 \* \_ \` \[ 等
    if (ch === "\\" && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|]/.test(text[i + 1]!)) {
      pushText(tokens, text[i + 1]!);
      i += 2;
      continue;
    }

    // 2. 行内代码 `...`
    if (ch === "`") {
      const tickCount = text.startsWith("``", i) ? 2 : 1;
      const delim = tickCount === 2 ? "``" : "`";
      const end = text.indexOf(delim, i + tickCount);
      if (end > i + tickCount) {
        tokens.push({ type: "code", text: text.slice(i + tickCount, end) });
        i = end + tickCount;
        continue;
      }
    }

    // 3. 粗斜体 ***...***
    if (depth < 3 && text.startsWith("***", i) && text[i + 3] && !/\s/.test(text[i + 3]!)) {
      const end = findClosing(text, i + 3, "***");
      if (end > i + 3) {
        tokens.push({
          type: "boldItalic",
          children: parseInlineMarkdown(text.slice(i + 3, end), depth + 1),
        });
        i = end + 3;
        continue;
      }
    }

    // 4. 粗体 **...** 或 __...__
    if (depth < 3 && (text.startsWith("**", i) || text.startsWith("__", i))) {
      const delim = text.startsWith("**", i) ? "**" : "__";
      if (text[i + 2] && !/\s/.test(text[i + 2]!)) {
        const end = findClosing(text, i + 2, delim);
        if (end > i + 2) {
          tokens.push({
            type: "bold",
            children: parseInlineMarkdown(text.slice(i + 2, end), depth + 1),
          });
          i = end + 2;
          continue;
        }
      }
    }

    // 5. 删除线 ~~...~~
    if (depth < 3 && text.startsWith("~~", i) && text[i + 2] && !/\s/.test(text[i + 2]!)) {
      const end = findClosing(text, i + 2, "~~");
      if (end > i + 2) {
        tokens.push({
          type: "strike",
          children: parseInlineMarkdown(text.slice(i + 2, end), depth + 1),
        });
        i = end + 2;
        continue;
      }
    }

    // 6. 斜体 *...*
    if (depth < 3 && ch === "*" && text[i + 1] && !/\s|\*/.test(text[i + 1]!)) {
      const end = findClosing(text, i + 1, "*");
      if (end > i + 1) {
        tokens.push({
          type: "italic",
          children: parseInlineMarkdown(text.slice(i + 1, end), depth + 1),
        });
        i = end + 1;
        continue;
      }
    }

    // 7. 链接 [label](href) 与 引用角标 [n]
    if (ch === "[") {
      const citeMatch = /^\[(\d{1,2})\](?!\()/.exec(text.slice(i));
      if (citeMatch) {
        const n = Number(citeMatch[1]);
        if (n >= 1 && n <= 20) {
          tokens.push({ type: "citation", index: n });
          i += citeMatch[0].length;
          continue;
        }
      }

      const closeBracket = text.indexOf("]", i + 1);
      if (closeBracket > i + 1 && text[closeBracket + 1] === "(") {
        const closeParen = text.indexOf(")", closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket);
          const href = text.slice(closeBracket + 2, closeParen).trim();
          if (!label.includes("\n") && !href.includes("\n") && isSafeHref(href)) {
            tokens.push({ type: "link", label, href });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    pushText(tokens, ch);
    i++;
  }

  return tokens;
}
