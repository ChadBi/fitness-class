"use client";

/**
 * 教师上传资料：选文件 → 分片上传 → 服务端解析 → 刷新列表。
 *
 * 分片必须与 media.ts 的 MAX_CHUNK_BYTES 一致（8MB），否则会撞 nginx 12M 上限。
 * 上传接口已从 middleware matcher 排除，不会被截到 10MB。
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MATERIAL_ACCEPT, MAX_MATERIAL_BYTES } from "@/lib/exam/types";

const CHUNK_BYTES = 8 * 1024 * 1024;

type AiState = { checking: boolean; text: string; ok: boolean | null };

export function MaterialUploader({ classes }: { classes: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [ai, setAi] = useState<AiState>({ checking: false, text: "", ok: null });

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("请先选择资料文件");
      return;
    }
    if (file.size === 0) {
      setError("文件是空的");
      return;
    }
    if (file.size > MAX_MATERIAL_BYTES) {
      setError("单个资料不能超过 50MB");
      return;
    }

    setBusy(true);
    setError("");
    setProgress("正在创建上传任务…");
    try {
      const createRes = await fetch("/api/exam/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          size: file.size,
          ...(classId ? { classId } : {}),
        }),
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
        setProgress(`已上传 ${Math.round((offset / file.size) * 100)}%`);
      }

      setProgress("正在解析文档…");
      const doneRes = await fetch(`/api/exam/materials/${id}?action=complete`, { method: "POST" });
      const done = await doneRes.json();
      if (!doneRes.ok || !done.ok) throw new Error(done.error ?? "解析失败");

      if (done.material?.status === "FAILED") {
        setError(`文件已保存，但解析失败：${done.material.parseError ?? "未知原因"}`);
        setProgress("");
      } else {
        setProgress(done.truncated ? "解析完成（内容过长，已截断到 20 万字）" : "解析完成");
      }
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (e) {
      setProgress("");
      setError(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function checkAi() {
    setAi({ checking: true, text: "正在测试模型线路…", ok: null });
    try {
      const res = await fetch("/api/exam/health", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "自检失败");
      const p = j.ping as { ok: boolean; message: string; ms: number };
      setAi({
        checking: false,
        ok: p.ok,
        text: `${j.ai.model} · ${p.ok ? `连接正常（${p.ms}ms）` : p.message}`,
      });
    } catch (e) {
      setAi({ checking: false, ok: false, text: e instanceof Error ? e.message : "自检失败" });
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="display text-[14.5px] text-ink">上传资料</h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-sub">
            支持 PDF / DOCX / TXT / MD / XLSX，单文件 ≤ 50MB。上传后自动提取文字，供 AI 出题使用。
          </p>
        </div>
      </div>
      <div className="space-y-4 px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="exam-file">
              资料文件
            </label>
            <input
              id="exam-file"
              ref={fileRef}
              type="file"
              accept={MATERIAL_ACCEPT}
              className="input"
              disabled={busy}
            />
          </div>
          <div>
            <label className="label" htmlFor="exam-class">
              归档班级（可选）
            </label>
            <select
              id="exam-class"
              className="input"
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              disabled={busy}
            >
              <option value="">不指定（可发布到任意班级）</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="btn btn-primary" onClick={upload} disabled={busy}>
            {busy ? "处理中…" : "上传并解析"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={checkAi} disabled={ai.checking}>
            {ai.checking ? "检测中…" : "测试 AI 连接"}
          </button>
          {progress && <span className="text-[11.5px] text-sub">{progress}</span>}
        </div>

        {error && <p className="text-[11.5px] leading-relaxed text-grade-fail">{error}</p>}
        {ai.text && (
          <p className={`text-[11.5px] ${ai.ok ? "text-grade-excellent" : "text-grade-fail"}`}>
            AI 自检：{ai.text}
          </p>
        )}
      </div>
    </div>
  );
}
