/**
 * 共享知识库（KB）的公共契约：支持文件格式、可见性、索引状态。
 * 同时服务「随堂考试与 AI 出题」与「多角色智能体 RAG」。
 */

export const KB_EXTS = ["pdf", "docx", "txt", "md", "xlsx", "csv"] as const;
export type KbExt = (typeof KB_EXTS)[number];

export const KB_ACCEPT = ".pdf,.docx,.txt,.md,.xlsx,.csv";

export const KB_MIME_BY_EXT: Record<KbExt, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
};

/** 单个文档上限 50MB（分片 ≤8MB，绕开 nginx 12MB 限制） */
export const MAX_KB_BYTES = 50 * 1024 * 1024;

export const KB_SCOPES = ["PUBLIC", "TEACHER_PRIVATE"] as const;
export type KbScopeType = (typeof KB_SCOPES)[number];

export const KB_INDEX_STATUSES = ["PENDING", "INDEXING", "READY", "FAILED"] as const;
export type KbIndexStatusType = (typeof KB_INDEX_STATUSES)[number];

/** 文件名 → 白名单扩展名，防目录穿越与任意文件落盘 */
export function kbExtOf(fileName: string): KbExt | null {
  const m = /\.([a-z0-9]+)$/i.exec(fileName.trim());
  if (!m) return null;
  const ext = m[1]!.toLowerCase();
  return (KB_EXTS as readonly string[]).includes(ext) ? (ext as KbExt) : null;
}

/** 分片文件名用的 id：20–40 位字母数字，符合 media.ts 的 ID_RE */
export function isKbId(id: string): boolean {
  return /^[a-z0-9]{20,40}$/i.test(id);
}
