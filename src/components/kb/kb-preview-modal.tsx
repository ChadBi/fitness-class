"use client";

/**
 * 共享知识库文档在线预览弹窗：
 *  - Tab 1「源文件预览」：PDF 内嵌 iframe / DOCX 语义化富文本 / XLSX & CSV 表格矩阵（支持多 Sheet 切换）/ MD 渲染 / TXT 原文
 *  - Tab 2「解析后文本」：全文阅读、关键词页内检索高亮与一键复制
 *  - Tab 3「RAG 切片」：查看切分后的向量切片内容与章节归属
 */
import { Fragment, useEffect, useMemo, useState } from "react";
import { MarkdownContent } from "@/components/agent/markdown-content";
import type { SourcePreview } from "@/lib/kb/preview";

interface PreviewPayload {
  document: {
    id: string;
    scope: "PUBLIC" | "TEACHER_PRIVATE";
    fileName: string;
    ext: string | null;
    sizeBytes: number;
    charCount: number;
    status: string;
    parseError: string | null;
    indexStatus: string;
    chunkCount: number;
    embeddingModel: string | null;
    hasOriginal: boolean;
  };
  sourcePreview: SourcePreview;
  parsedText: string;
  textTruncated: boolean;
  chunks: Array<{
    id: string;
    chunkIndex: number;
    section: string | null;
    content: string;
    charCount: number;
  }>;
}

type PreviewTab = "source" | "parsed" | "chunks";

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const kw = query.trim();
  if (!kw) return <>{text}</>;

  const lowerText = text.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = 0;

  while (cursor < text.length) {
    const pos = lowerText.indexOf(lowerKw, cursor);
    if (pos === -1) {
      nodes.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor)}</Fragment>);
      break;
    }
    if (pos > cursor) {
      nodes.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor, pos)}</Fragment>);
    }
    nodes.push(
      <mark key={`m-${matchIdx++}`} className="rounded bg-brand/25 px-0.5 text-ink">
        {text.slice(pos, pos + kw.length)}
      </mark>
    );
    cursor = pos + kw.length;
  }

  return <>{nodes}</>;
}

export function KbPreviewModal({
  docId,
  onClose,
}: {
  docId: string | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<PreviewPayload | null>(null);
  const [tab, setTab] = useState<PreviewTab>("source");
  const [sheetIdx, setSheetIdx] = useState(0);
  const [mdRaw, setMdRaw] = useState(false);
  const [textQuery, setTextQuery] = useState("");
  const [chunkQuery, setChunkQuery] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!docId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [docId, onClose]);

  useEffect(() => {
    if (!docId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setData(null);
    setTab("source");
    setSheetIdx(0);
    setMdRaw(false);
    setTextQuery("");
    setChunkQuery("");

    fetch(`/api/kb/documents/${docId}/preview`)
      .then(async (res) => {
        const j = await res.json();
        if (!res.ok || !j.ok) throw new Error(j.error ?? "预览加载失败");
        if (!cancelled) {
          setData(j as PreviewPayload);
          if ((j.sourcePreview as SourcePreview).kind === "missing" && j.parsedText) {
            setTab("parsed");
          }
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "预览加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [docId]);

  const parsedHitCount = useMemo(() => {
    const kw = textQuery.trim().toLowerCase();
    if (!kw || !data?.parsedText) return 0;
    const hay = data.parsedText.toLowerCase();
    let count = 0;
    let idx = 0;
    while ((idx = hay.indexOf(kw, idx)) !== -1) {
      count++;
      idx += kw.length;
    }
    return count;
  }, [data?.parsedText, textQuery]);

  const filteredChunks = useMemo(() => {
    if (!data?.chunks) return [];
    const kw = chunkQuery.trim().toLowerCase();
    if (!kw) return data.chunks;
    return data.chunks.filter(
      (c) =>
        c.content.toLowerCase().includes(kw) ||
        (c.section?.toLowerCase().includes(kw) ?? false)
    );
  }, [data?.chunks, chunkQuery]);

  if (!docId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="文档预览"
    >
      <div
        className="card flex h-[min(86vh,780px)] w-full max-w-5xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="display truncate text-[15px] text-ink">
                {data?.document.fileName ?? "文档预览"}
              </h2>
              {data && (
                <span className="tag">
                  {data.document.scope === "PUBLIC" ? "公共" : "私有"}
                </span>
              )}
              {data?.document.ext && (
                <span className="tag uppercase">{data.document.ext}</span>
              )}
            </div>
            {data && (
              <p className="mt-1 text-[11px] text-sub">
                {formatSize(data.document.sizeBytes)} · {data.document.charCount.toLocaleString()} 字 ·{" "}
                {data.document.chunkCount} 切片
                {data.document.embeddingModel ? ` · ${data.document.embeddingModel}` : ""}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {data?.document.hasOriginal && (
              <a
                href={`/api/kb/documents/${data.document.id}/file?download=1`}
                className="btn btn-ghost"
              >
                下载源文件
              </a>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="关闭预览">
              关闭
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-well/40 px-5 py-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "source", label: "源文件预览" },
                { id: "parsed", label: "解析后文本" },
                { id: "chunks", label: `RAG 切片 (${data?.chunks.length ?? 0})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`rounded-btn px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  tab === item.id
                    ? "bg-brand text-white"
                    : "text-body hover:bg-well hover:text-ink"
                }`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading && <p className="py-16 text-center text-[12.5px] text-sub">正在加载预览内容…</p>}
          {error && <p className="py-12 text-center text-[12.5px] text-grade-fail">{error}</p>}

          {!loading && !error && data && tab === "source" && (
            <>
              {data.sourcePreview.kind === "pdf" && (
                <div className="flex h-full min-h-[520px] flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-sub">
                    <span>使用浏览器内置 PDF 阅读器预览；若无法内嵌显示，可点击右侧在新窗口打开。</span>
                    <a
                      href={data.sourcePreview.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-brand hover:underline"
                    >
                      新窗口打开 PDF →
                    </a>
                  </div>
                  <iframe
                    src={data.sourcePreview.fileUrl}
                    title={data.document.fileName}
                    className="min-h-[480px] w-full flex-1 rounded-btn border border-line bg-white"
                  />
                </div>
              )}

              {data.sourcePreview.kind === "docx" && (
                <div className="space-y-2">
                  {data.sourcePreview.truncated && (
                    <p className="text-[11px] text-grade-pass">文档内容较长，源文件预览已截取前 20 万字符。</p>
                  )}
                  <div
                    className="rounded-btn border border-line bg-well/20 p-5 text-[13px] leading-relaxed text-body [&_h1]:mb-2 [&_h1]:mt-4 [&_h1]:text-[16px] [&_h1]:font-bold [&_h1]:text-ink [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-[14.5px] [&_h2]:font-semibold [&_h2]:text-ink [&_h3]:mb-1.5 [&_h3]:mt-2.5 [&_h3]:text-[13.5px] [&_h3]:font-semibold [&_h3]:text-ink [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_strong]:text-ink [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-line [&_th]:bg-well [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-ink [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
                    dangerouslySetInnerHTML={{ __html: data.sourcePreview.html }}
                  />
                </div>
              )}

              {data.sourcePreview.kind === "sheets" && (
                <div className="space-y-3">
                  {data.sourcePreview.sheets.length === 0 ? (
                    <p className="py-10 text-center text-[12px] text-sub">表格内容为空</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {data.sourcePreview.sheets.map((s, i) => (
                            <button
                              key={`${s.name}-${i}`}
                              type="button"
                              onClick={() => setSheetIdx(i)}
                              className={`rounded-btn border px-2.5 py-1 text-[11.5px] transition-colors ${
                                sheetIdx === i
                                  ? "border-brand bg-brand-soft/60 font-semibold text-brand"
                                  : "border-line bg-card text-body hover:bg-well"
                              }`}
                            >
                              {s.name}（{s.totalRows} 行）
                            </button>
                          ))}
                        </div>
                        {data.sourcePreview.sheets[sheetIdx]?.truncated && (
                          <span className="text-[11px] text-grade-pass">
                            仅展示前 200 行 × 30 列，完整数据可点击右上角下载
                          </span>
                        )}
                      </div>

                      {(() => {
                        const sheet = data.sourcePreview.sheets[sheetIdx];
                        if (!sheet || sheet.rows.length === 0) {
                          return <p className="py-8 text-center text-[12px] text-sub">当前工作表暂无数据</p>;
                        }
                        const [head, ...body] = sheet.rows;
                        return (
                          <div className="overflow-auto rounded-btn border border-line">
                            <table className="w-full border-collapse text-[12px]">
                              <thead className="sticky top-0 bg-well">
                                <tr className="border-b border-line">
                                  {(head ?? []).map((cell, cIdx) => (
                                    <th
                                      key={cIdx}
                                      className="whitespace-nowrap border-r border-line/60 px-3 py-2 text-left font-semibold text-ink last:border-r-0"
                                    >
                                      {cell || `列 ${cIdx + 1}`}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {body.map((row, rIdx) => (
                                  <tr key={rIdx} className="border-b border-line/50 last:border-0 hover:bg-well/40">
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className="border-r border-line/40 px-3 py-1.5 text-body last:border-r-0"
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              )}

              {data.sourcePreview.kind === "markdown" && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-sub">
                      {data.sourcePreview.truncated ? "原文件较长，已截取前 20 万字符" : "Markdown 源文件"}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost py-1 text-[11px]"
                      onClick={() => setMdRaw((v) => !v)}
                    >
                      {mdRaw ? "切换排版视图" : "查看原始源码"}
                    </button>
                  </div>
                  {mdRaw ? (
                    <pre className="whitespace-pre-wrap break-words rounded-btn border border-line bg-well/40 p-4 font-mono text-[12px] leading-relaxed text-body">
                      {data.sourcePreview.text}
                    </pre>
                  ) : (
                    <div className="rounded-btn border border-line bg-well/20 p-4">
                      <MarkdownContent content={data.sourcePreview.text} />
                    </div>
                  )}
                </div>
              )}

              {data.sourcePreview.kind === "text" && (
                <div className="space-y-2">
                  {data.sourcePreview.truncated && (
                    <p className="text-[11px] text-grade-pass">文本较长，已截取前 20 万字符。</p>
                  )}
                  <pre className="whitespace-pre-wrap break-words rounded-btn border border-line bg-well/40 p-4 font-mono text-[12px] leading-relaxed text-body">
                    {data.sourcePreview.text}
                  </pre>
                </div>
              )}

              {data.sourcePreview.kind === "missing" && (
                <div className="rounded-btn border border-dashed border-line bg-well/30 px-6 py-12 text-center">
                  <p className="text-[13px] font-medium text-ink">{data.sourcePreview.reason}</p>
                  {data.parsedText && (
                    <button
                      type="button"
                      className="btn btn-primary mt-4"
                      onClick={() => setTab("parsed")}
                    >
                      查看解析后文本 →
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {!loading && !error && data && tab === "parsed" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-[220px] flex-1 items-center gap-2">
                  <input
                    className="input flex-1"
                    value={textQuery}
                    onChange={(e) => setTextQuery(e.target.value)}
                    placeholder="在解析后文本中搜索关键词…"
                  />
                  {textQuery.trim() && (
                    <span className="shrink-0 text-[11px] text-sub">命中 {parsedHitCount} 处</span>
                  )}
                </div>
                {data.parsedText && (
                  <button
                    type="button"
                    className="btn btn-ghost shrink-0"
                    onClick={() => {
                      void navigator.clipboard.writeText(data.parsedText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? "已复制全文" : "复制全文"}
                  </button>
                )}
              </div>

              {data.textTruncated && (
                <p className="text-[11px] text-grade-pass">文本总长超过 20 万字，预览已截取前 20 万字符。</p>
              )}

              {!data.parsedText ? (
                <p className="py-10 text-center text-[12px] text-sub">
                  {data.document.parseError ? `解析失败：${data.document.parseError}` : "暂无解析后文本"}
                </p>
              ) : (
                <pre className="whitespace-pre-wrap break-words rounded-btn border border-line bg-well/40 p-4 font-sans text-[12.5px] leading-relaxed text-body">
                  <HighlightText text={data.parsedText} query={textQuery} />
                </pre>
              )}
            </div>
          )}

          {!loading && !error && data && tab === "chunks" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  className="input max-w-sm"
                  value={chunkQuery}
                  onChange={(e) => setChunkQuery(e.target.value)}
                  placeholder="筛选切片章节或内容…"
                />
                <span className="text-[11px] text-sub">
                  共 {data.chunks.length} 块{chunkQuery.trim() ? `（筛选后 ${filteredChunks.length} 块）` : ""}
                </span>
              </div>

              {filteredChunks.length === 0 ? (
                <p className="py-10 text-center text-[12px] text-sub">暂无匹配的 RAG 切片</p>
              ) : (
                <div className="space-y-2.5">
                  {filteredChunks.map((c) => (
                    <div key={c.id} className="rounded-btn border border-line bg-well/40 p-3.5 text-[12px]">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-sub">
                        <div className="flex items-center gap-2">
                          <span className="tag">切片 #{c.chunkIndex + 1}</span>
                          {c.section && <span className="font-medium text-brand">{c.section}</span>}
                        </div>
                        <span>{c.charCount} 字</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words leading-relaxed text-body">
                        <HighlightText text={c.content} query={chunkQuery} />
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
