/**
 * 教师示范视频：录制（MediaRecorder）与分片上传。
 *
 * 只录**教师录制标准动作**时的摄像头画面，不录音频。学生训练时的摄像头一律不录、不传。
 *
 * 时间对齐：录制器在倒计时开始时启动（早于模板 t=0），
 * offsetMs = 模板 t=0 时刻 − 录制器 start 事件时刻，所以模板时间 t 对应视频 (t + offsetMs) 毫秒。
 */

import fixWebmDuration from "fix-webm-duration";

/** 优先 MP4/H.264：所有浏览器（含 iOS Safari）都能播；不支持时退回 WebM */
const CANDIDATES = [
  "video/mp4;codecs=avc1.42E01F",
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

export const DEMO_VIDEO_BITRATE = 2_500_000;
const CHUNK_BYTES = 8 * 1024 * 1024 - 64 * 1024;

export function pickRecorderMime(): string | null {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return null;
  for (const m of CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* 某些浏览器对带 codecs 的串直接抛错 */
    }
  }
  return null;
}

export function mimeLabel(mime: string): string {
  return mime.startsWith("video/mp4") ? "MP4 · H.264" : "WebM";
}

export interface DemoRecording {
  stop(): Promise<{ blob: Blob; mime: string } | null>;
  cancel(): void;
  /** 录制器 start 事件的 performance.now()；还没开始为 0 */
  startedAt(): number;
  /** 已产出的字节数（每秒更新） */
  bytes(): number;
  mime: string;
}

export function startDemoRecording(stream: MediaStream): DemoRecording | null {
  const mime = pickRecorderMime();
  if (!mime) return null;
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: DEMO_VIDEO_BITRATE });
  } catch {
    return null;
  }
  const chunks: Blob[] = [];
  let size = 0;
  let started = 0;
  let cancelled = false;
  rec.onstart = () => {
    started = performance.now();
  };
  rec.ondataavailable = (e) => {
    if (cancelled || !e.data || e.data.size === 0) return;
    chunks.push(e.data);
    size += e.data.size;
  };
  rec.start(1000);
  const actualMime = rec.mimeType || mime;

  return {
    mime: actualMime,
    startedAt: () => started,
    bytes: () => size,
    cancel() {
      cancelled = true;
      chunks.length = 0;
      if (rec.state !== "inactive") rec.stop();
    },
    stop() {
      return new Promise((resolve) => {
        if (cancelled || rec.state === "inactive") {
          resolve(null);
          return;
        }
        const durationMs = started ? performance.now() - started : 0;
        rec.onstop = async () => {
          if (cancelled || chunks.length === 0) {
            resolve(null);
            return;
          }
          let blob = new Blob(chunks, { type: actualMime });
          // Chrome 录的 WebM 没写总时长，不补的话 <video> 无法拖动、duration 是 Infinity
          if (actualMime.startsWith("video/webm") && durationMs > 0) {
            try {
              blob = await fixWebmDuration(blob, durationMs, { logger: false });
            } catch {
              /* 补不上也能播，只是不能精确跳转 */
            }
          }
          resolve({ blob, mime: actualMime });
        };
        rec.stop();
      });
    },
  };
}

export interface UploadProgress {
  sent: number;
  total: number;
}

/**
 * 分片上传（每片 < 8MB，绕开 nginx 12MB 与 Cloudflare 单请求上限）。
 * 服务端返回 409 时带上它已收到的字节数，从那里续传；同一片最多重试 3 次。
 */
export async function uploadDemoVideo(
  routineId: string,
  blob: Blob,
  mime: string,
  offsetMs: number,
  onProgress: (p: UploadProgress) => void,
  startFrom = 0
): Promise<{ ok: true } | { ok: false; error: string; received: number }> {
  const base = `/api/aerobics/routines/${routineId}/video`;
  let offset = startFrom;
  let retries = 0;
  onProgress({ sent: offset, total: blob.size });

  while (offset < blob.size) {
    const end = Math.min(blob.size, offset + CHUNK_BYTES);
    let res: Response;
    try {
      res = await fetch(`${base}?offset=${offset}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: blob.slice(offset, end),
      });
    } catch {
      if (++retries > 3) return { ok: false, error: "网络中断，视频没有传完", received: offset };
      await new Promise((r) => setTimeout(r, 800 * retries));
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; received?: number };
    if (res.status === 409 && typeof json.received === "number") {
      if (++retries > 3) return { ok: false, error: json.error ?? "上传偏移反复不一致", received: json.received };
      offset = json.received;
      continue;
    }
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error ?? `上传失败（HTTP ${res.status}）`, received: offset };
    }
    retries = 0;
    offset = end;
    onProgress({ sent: offset, total: blob.size });
  }

  const done = await fetch(`${base}?action=complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mime, size: blob.size, offsetMs: Math.round(Math.min(10000, Math.max(0, offsetMs))) }),
  }).catch(() => null);
  if (!done) return { ok: false, error: "网络中断，视频没有登记成功", received: offset };
  const dj = (await done.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!done.ok || !dj.ok) return { ok: false, error: dj.error ?? `视频登记失败（HTTP ${done.status}）`, received: 0 };
  return { ok: true };
}
