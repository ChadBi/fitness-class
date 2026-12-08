"use client";

/**
 * 教师批量上传资料：多选/拖拽 → 队列分片上传 → 服务端解析 → 汇总刷新。
 *
 * v2：资料不再按班级归档；解析成功后服务端只留全文文本、删除原始文件。
 * 分片必须与 media.ts 的 MAX_CHUNK_BYTES 一致（8MB），否则会撞 nginx 12M 上限。
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MATERIAL_ACCEPT, MAX_MATERIAL_BYTES } from "@/lib/exam/types";

const CHUNK_BYTES = 8 * 1024 * 1024;
const CONCURRENCY = 2;

type QueueState = "waiting" | "uploading" | "parsing" | "done" | "failed";

interface QueueItem {
  name: string;
  size: number;
  state: QueueState;
  progress: number;
  error?: string;
}

const STATE_LABEL: Record<QueueState, string> = {
  waiting: "排队中",
  uploading: "上传中",
  parsing: "解析中",
  done: "已解析",
  failed: "失败",
};

export function MaterialUploader({ onDone }: { onDone?: () => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  function patch(index: number, data: Partial<QueueItem>) {
    setQueue((prev) => prev.map((it, i) => (i === index ? { ...it, ...data } : it)));
  }

  async function uploadOne(file: File, index: number) {
    try {
      patch(index, { state: "uploading", progress: 0, error: undefined });
      const createRes = await fetch("/api/exam/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, size: file.size }),
      });
      const created = await createRes.json();
      if (!createRes.ok || !created.ok) throw new Error(created.error ?? "创建上传任务失败");
      const id: string = created.id;

      let offset = 0;
      while (offset < file.size) {
        const blob = file.slice(offset, Math.min(offset + CHUNK_BYTES, file.size));
        const buf = await blob.arrayBuffer();
        const res = await fetch(`/api/exam/materials/${id}?offset=${offset}`, {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream" },
          body: buf,
        });
        const j = await res.json();
        if (!res.ok || !j.ok) throw new Error(j.error ?? `分片上传失败（offset ${offset}）`);
        offset = j.received as number;
        patch(index, { progress: Math.round((offset / file.size) * 100) });
      }

      patch(index, { state: "parsing", progress: 100 });
      const doneRes = await fetch(`/api/exam/materials/${id}?action=complete`, { method: "POST" });
      const done = await doneRes.json();
      if (!doneRes.ok || !done.ok) throw new Error(done.error ?? "解析失败");
      if (done.material?.status === "FAILED") {
        patch(index, { state: "failed", error: done.material.parseError ?? "解析失败，可在列表重试" });
      } else {
        patch(index, { state: "done" });
      }
    } catch (e) {
      patch(index, { state: "failed", error: e instanceof Error ? e.message : "上传失败" });
    }
  }

  async function start(files: File[]) {
    if (files.length === 0) return;
    const invalid = files.find((f) => f.size === 0 || f.size > MAX_MATERIAL_BYTES);
    if (invalid) {
      setError(`「${invalid.name}」超过 50MB 或是空文件`);
      return;
    }
    setBusy(true);
    setError("");
    setQueue(files.map((f) => ({ name: f.name, size: f.size, state: "waiting", progress: 0 })));
    try {
      let cursor = 0;
      const worker = async () => {
        while (cursor < files.length) {
          const i = cursor++;
          await uploadOne(files[i]!, i);
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker()));
      if (fileRef.current) fileRef.current.value = "";
      onDone?.();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const finished = queue.filter((q) => q.state === "done" || q.state === "failed").length;

  return (
    <div
      className="space-y-3"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!busy) void start(Array.from(e.dataTransfer.files));
      }}
    >
      <div
        className={`rounded-btn border border-dashed px-4 py-5 text-center transition-colors ${
          dragging ? "border-brand bg-well" : "border-line"
        }`}
      >
        <p className="text-[12px] leading-relaxed text-sub">
          拖拽多个文件到这里，或一次选择多份 · PDF / DOCX / TXT / MD / XLSX / CSV · 单文件 ≤ 50MB
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
          <input
            id="exam-files"
            ref={fileRef}
            type="file"
            multiple
            accept={MATERIAL_ACCEPT}
            className="hidden"
            disabled={busy}
            onChange={(e) => void start(Array.from(e.target.files ?? []))}
          />
          <label htmlFor="exam-files" className={`btn ${busy ? "btn-ghost" : "btn-primary"}`}>
            {busy ? "处理中…" : "选择资料文件"}
          </label>
          <span className="text-[11px] text-sub">解析后只保留全文文本，原始文件自动清理</span>
        </div>
      </div>

      {queue.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-sub">
            已完成 {finished}/{queue.length}
          </p>
          {queue.map((q, i) => (
            <div key={`${q.name}-${i}`} className="rounded-btn border border-line px-3 py-2">
              <div className="flex items-center justify-between gap-3 text-[11.5px]">
                <span className="truncate text-ink">{q.name}</span>
                <span
                  className={`shrink-0 font-semibold ${
                    q.state === "failed" ? "text-grade-fail" : q.state === "done" ? "text-grade-excellent" : "text-sub"
                  }`}
                >
                  {STATE_LABEL[q.state]}
                  {q.state === "uploading" ? ` ${q.progress}%` : ""}
                </span>
              </div>
              {q.state === "uploading" && (
                <div className="mt-1.5 h-1 w-full rounded bg-well">
                  <div className="h-1 rounded bg-brand" style={{ width: `${q.progress}%` }} />
                </div>
              )}
              {q.error && <p className="mt-1 text-[11px] leading-relaxed text-grade-fail">{q.error}</p>}
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-[11.5px] text-grade-fail">{error}</p>}
    </div>
  );
}
