/**
 * 示范视频的本地磁盘存储。
 *
 * 线上文件放在 Docker 数据卷（/app/media），开发时默认放项目根目录的 media/（已 gitignore）。
 * 数据库只记相对 MEDIA_DIR 的路径，挂载点换了也不用改库。
 *
 * 上传走分片：每片 ≤ 8MB，绕开 nginx 12MB 与 Cloudflare 100MB 的单请求上限。
 * 分片先追加到 <id>.part，complete 时再 rename 成正式文件。
 *
 * 这里只放与 Next 无关的纯 Node 逻辑，scripts/test-media.ts 可以直接 import 做单测。
 */

import fs from "node:fs";
import path from "node:path";
import type { KbExt } from "./kb/types";

export const MEDIA_DIR = path.resolve(process.env.MEDIA_DIR?.trim() || path.join(process.cwd(), "media"));

/** 单片上限 */
export const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
/** 单个视频累计上限 */
export const MAX_VIDEO_BYTES = 400 * 1024 * 1024;
/** 剩余磁盘低于这个值就拒收，给数据库和日志留余地 */
export const MIN_FREE_BYTES = 1024 * 1024 * 1024;
/** 视频与关键点时间轴的最大偏移 */
export const MAX_VIDEO_OFFSET_MS = 10_000;

const ID_RE = /^[a-z0-9]{20,40}$/i;

export function isMediaId(id: string): boolean {
  return ID_RE.test(id);
}

/** id 会拼进文件路径，必须先过白名单，防目录穿越 */
export function assertMediaId(id: string): void {
  if (!isMediaId(id)) throw new Error(`非法的媒体 id：${JSON.stringify(id).slice(0, 60)}`);
}

export type VideoExt = "mp4" | "webm";

const EXT_BY_MIME: Record<string, VideoExt> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/** "video/webm;codecs=vp9,opus" → "video/webm" */
export function baseMime(mime: string): string {
  return mime.split(";")[0]!.trim().toLowerCase();
}

/** 只认 mp4 / webm，其他返回 null */
export function videoExtForMime(mime: string): VideoExt | null {
  return EXT_BY_MIME[baseMime(mime)] ?? null;
}

export function routineVideoDir(): string {
  return path.join(MEDIA_DIR, "routines");
}

/** 存库用的相对路径（统一正斜杠） */
export function routineVideoRelPath(id: string, ext: VideoExt): string {
  assertMediaId(id);
  return path.posix.join("routines", `${id}.${ext}`);
}

export function routineVideoPath(id: string, ext: VideoExt): string {
  return resolveMediaPath(routineVideoRelPath(id, ext));
}

/** 分片暂存文件 */
export function partPath(id: string): string {
  assertMediaId(id);
  return path.join(routineVideoDir(), `${id}.part`);
}

/** 库里的相对路径 → 绝对路径；越出 MEDIA_DIR 直接抛错 */
export function resolveMediaPath(rel: string): string {
  const abs = path.resolve(MEDIA_DIR, rel);
  if (!abs.startsWith(MEDIA_DIR + path.sep)) {
    throw new Error(`媒体路径越界：${rel}`);
  }
  return abs;
}

export async function ensureDir(dir: string = routineVideoDir()): Promise<void> {
  await fs.promises.mkdir(dir, { recursive: true });
}

/** MEDIA_DIR 所在分区的可用字节数（非 root 可用部分） */
export async function freeBytes(dir: string = MEDIA_DIR): Promise<number> {
  await ensureDir(dir);
  const s = await fs.promises.statfs(dir);
  return Number(s.bavail) * Number(s.bsize);
}

/** 文件大小；不存在返回 null */
export async function fileSize(p: string): Promise<number | null> {
  try {
    return (await fs.promises.stat(p)).size;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** 删除文件，不存在不算错 */
export async function removeFile(p: string): Promise<void> {
  try {
    await fs.promises.unlink(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

/**
 * 粗验文件头，防止把任意文件当视频存进来再以 video/* 吐给浏览器。
 *  - MP4（含 MediaRecorder 产出的 fragmented MP4）：第 4~7 字节是 "ftyp"
 *  - WebM（EBML）：以 1A 45 DF A3 开头
 */
export function sniffVideoExt(head: Uint8Array): VideoExt | null {
  if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    return "mp4";
  }
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return "webm";
  }
  return null;
}

export async function readHead(p: string, n = 16): Promise<Uint8Array> {
  const fh = await fs.promises.open(p, "r");
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** 前端引用视频的 src；带上传时间，换视频后浏览器缓存自然失效 */
export function routineVideoSrc(id: string, uploadedAt: Date): string {
  return `/api/aerobics/routines/${id}/video?v=${uploadedAt.getTime()}`;
}

/* ─────────────────────────── Range 解析 ─────────────────────────── */

export type RangeResult =
  /** 没有 Range、或格式不认识（RFC 9110 允许忽略），返回整个文件 */
  | { kind: "none" }
  /** 闭区间 [start, end] */
  | { kind: "partial"; start: number; end: number }
  /** 语法正确但越界 → 416 */
  | { kind: "unsatisfiable" };

/**
 * 只支持单段：bytes=a-b、bytes=a-、bytes=-n。
 * 多段（含逗号）直接按 none 处理，视频播放器不会发多段请求。
 */
export function parseRange(header: string | null | undefined, size: number): RangeResult {
  if (!header) return { kind: "none" };
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m) return { kind: "none" };
  const [, a, b] = m;
  if (a === "" && b === "") return { kind: "none" };

  if (a === "") {
    // 后缀：最后 n 字节
    const n = Number(b);
    if (!Number.isSafeInteger(n)) return { kind: "none" };
    if (n === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - n), end: size - 1 };
  }

  const start = Number(a);
  if (!Number.isSafeInteger(start)) return { kind: "none" };
  let end = b === "" ? size - 1 : Number(b);
  if (!Number.isSafeInteger(end)) return { kind: "none" };
  // a > b 属于无效语法，按规范忽略 Range
  if (b !== "" && end < start) return { kind: "none" };
  if (start >= size) return { kind: "unsatisfiable" };
  if (end >= size) end = size - 1;
  return { kind: "partial", start, end };
}

/* ─────────────────────── 共享知识库 / 考试资料 ───────────────────────
 *
 * 与示范视频共用 MEDIA_DIR 卷但独立子目录，避免两套业务的临时文件混在一起。
 * id 用 32 位小写 hex，仍受 assertMediaId 的白名单约束（防目录穿越）。
 * 分片沿用 ≤8MB 的策略：nginx 12M 单请求上限 + middleware 10MB 截断都绕得开。
 */

export function kbDocumentsDir(): string {
  return path.join(MEDIA_DIR, "kb", "documents");
}

export function kbDocumentRelPath(id: string, ext: KbExt): string {
  assertMediaId(id);
  return path.posix.join("kb", "documents", `${id}.${ext}`);
}

export function kbDocumentPath(id: string, ext: KbExt): string {
  return resolveMediaPath(kbDocumentRelPath(id, ext));
}

export function kbPartPath(id: string): string {
  assertMediaId(id);
  return path.join(kbDocumentsDir(), `${id}.part`);
}

export function examMaterialsDir(): string {
  return path.join(MEDIA_DIR, "exam", "materials");
}

export function examMaterialRelPath(id: string, ext: KbExt): string {
  assertMediaId(id);
  return path.posix.join("exam", "materials", `${id}.${ext}`);
}

export function examMaterialPath(id: string, ext: KbExt): string {
  return resolveMediaPath(examMaterialRelPath(id, ext));
}

/** 未完成的上传暂存文件 */
export function examPartPath(id: string): string {
  assertMediaId(id);
  return path.join(examMaterialsDir(), `${id}.part`);
}
