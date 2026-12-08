/**
 * 知识库 RAG 切片器：
 *  - 按 500–800 字切片，块间留 100 字重叠，避免语义在边界被切断
 *  - 识别 Markdown / 页码 / Sheet 标题作为 section 溯源字段
 *  - Excel / CSV 表格切片自动携带所在 Sheet 的首行表头，防止后续切片丢失列名
 */

export interface RagChunk {
  index: number;
  section: string | null;
  content: string;
  charCount: number;
}

const HEADING_RE = /^#{1,3}\s+(.+)$/;

export function chunkForRag(
  text: string,
  opts: { maxChars?: number; overlap?: number } = {}
): RagChunk[] {
  const maxChars = Math.max(200, opts.maxChars ?? 700);
  const overlap = Math.min(Math.floor(maxChars / 3), Math.max(0, opts.overlap ?? 100));
  const body = text.trim();
  if (!body) return [];

  const lines = body.split("\n");
  const chunks: RagChunk[] = [];
  let section: string | null = null;
  let tableHeader: string | null = null;
  let sawSectionContent = false;
  let buf = "";

  const pushChunk = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    chunks.push({
      index: chunks.length,
      section,
      content: trimmed,
      charCount: trimmed.length,
    });
  };

  const carryOverlap = (prev: string): string => {
    if (overlap <= 0 || prev.length <= overlap) return "";
    let tail = prev.slice(-overlap).trimStart();
    if (tableHeader && !tail.includes(tableHeader)) {
      tail = `[表头] ${tableHeader}\n${tail}`;
    }
    return tail;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const heading = HEADING_RE.exec(line.trim());
    if (heading) {
      if (buf.trim()) {
        pushChunk(buf);
        buf = "";
      }
      section = heading[1]!.trim().slice(0, 120);
      tableHeader = null;
      sawSectionContent = false;
      continue;
    }

    if (!line.trim()) {
      if (buf && !buf.endsWith("\n")) buf += "\n";
      continue;
    }

    if (!sawSectionContent) {
      sawSectionContent = true;
      if (line.includes("\t")) tableHeader = line.trim();
    }

    // 单行超长时按长度硬切，保证每块不超过上限
    if (line.length > maxChars) {
      if (buf.trim()) {
        pushChunk(buf);
        buf = carryOverlap(buf);
      }
      let start = 0;
      while (start < line.length) {
        const end = Math.min(start + maxChars, line.length);
        const slice = line.slice(start, end);
        const prefixed =
          start > 0 && tableHeader && !slice.startsWith("[表头]")
            ? `[表头] ${tableHeader}\n${slice}`
            : slice;
        pushChunk(prefixed);
        if (end >= line.length) break;
        start = Math.max(end - overlap, start + 1);
      }
      buf = "";
      continue;
    }

    const sep = buf ? "\n" : "";
    if (buf.length + sep.length + line.length > maxChars && buf.trim()) {
      pushChunk(buf);
      const nextPrefix = carryOverlap(buf);
      buf = nextPrefix ? `${nextPrefix}\n${line}` : line;
    } else {
      buf += `${sep}${line}`;
    }
  }

  if (buf.trim()) pushChunk(buf);
  return chunks;
}
