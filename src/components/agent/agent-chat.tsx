"use client";

/**
 * 多角色智能体对话面板（同时复用在独立页面与全局右下角悬浮抽屉）：
 *  - 多轮会话切换与新建 / 删除
 *  - SSE 流式回复 + 工具执行进度 + 结构化数据卡片 + 知识库引用溯源
 */
import type { Role } from "@prisma/client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  STARTER_PROMPTS,
  type AgentCard,
  type AgentCitation,
  type AgentStreamEvent,
  type AgentToolTrace,
} from "@/lib/agent/types";
import { MarkdownContent } from "./markdown-content";

interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

interface ChatMessage {
  id: string;
  sender: "USER" | "ASSISTANT";
  content: string;
  toolCalls?: AgentToolTrace[];
  citations?: AgentCitation[];
  cards?: AgentCard[];
  model?: string | null;
}

function CardView({ card }: { card: AgentCard }) {
  if (card.kind === "stats") {
    return (
      <div className="rounded-btn border border-line bg-well/60 p-3">
        <p className="mb-2 text-[11px] font-semibold text-ink">{card.title}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {card.items.map((it, i) => (
            <div key={i} className="rounded-btn border border-line/70 bg-card px-2.5 py-2">
              <div className="text-[10px] text-sub">{it.label}</div>
              <div className="num mt-0.5 text-[16px] text-ink">{it.value}</div>
              {it.hint && <div className="text-[10px] text-brand">{it.hint}</div>}
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (card.kind === "bars") {
    const max = Math.max(...card.rows.map((r) => r.value), 1);
    return (
      <div className="rounded-btn border border-line bg-well/60 p-3">
        <p className="mb-2 text-[11px] font-semibold text-ink">{card.title}</p>
        <div className="space-y-1.5">
          {card.rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2 text-[11px]">
              <span className="w-24 shrink-0 truncate text-body" title={r.label}>
                {r.label}
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-well">
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.max(4, (r.value / max) * 100)}%` }}
                />
              </div>
              <span className="num w-14 shrink-0 text-right text-ink">
                {r.value.toFixed(1)}
                {card.unit ?? ""}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-btn border border-line bg-well/60 p-3">
      <p className="mb-2 text-[11px] font-semibold text-ink">{card.title}</p>
      <table className="w-full text-[11px]">
        <thead>
          <tr>
            {card.columns.map((c, i) => (
              <th key={i} className="border-b border-line px-2 py-1 text-left text-sub">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {card.rows.map((row, rIdx) => (
            <tr key={rIdx} className="border-b border-line/50 last:border-0">
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="px-2 py-1 text-body">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AgentChat({
  role,
  mode = "page",
}: {
  role: Role;
  mode?: "page" | "drawer";
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [statusLabel, setStatusLabel] = useState("");
  const [error, setError] = useState("");
  const [expandedCite, setExpandedCite] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/conversations");
      const j = await res.json();
      if (res.ok && j.ok) setConversations(j.conversations ?? []);
    } catch {
      /* 列表加载失败不阻塞新对话 */
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streaming]);

  async function selectConversation(id: string) {
    setError("");
    setActiveId(id);
    try {
      const res = await fetch(`/api/agent/conversations/${id}`);
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "读取会话失败");
      setMessages(
        (j.conversation?.messages ?? []).map((m: Record<string, unknown>) => ({
          id: String(m.id),
          sender: m.sender === "USER" ? "USER" : "ASSISTANT",
          content: String(m.content ?? ""),
          toolCalls: Array.isArray(m.toolCalls) ? (m.toolCalls as AgentToolTrace[]) : [],
          citations: Array.isArray(m.citations) ? (m.citations as AgentCitation[]) : [],
          cards: Array.isArray(m.cards) ? (m.cards as AgentCard[]) : [],
          model: typeof m.model === "string" ? m.model : null,
        }))
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取会话失败");
    }
  }

  async function deleteConversation(id: string) {
    await fetch(`/api/agent/conversations/${id}`, { method: "DELETE" }).catch(() => {});
    if (activeId === id) {
      setActiveId(null);
      setMessages([]);
    }
    void loadConversations();
  }

  function startNew() {
    abortRef.current?.abort();
    setActiveId(null);
    setMessages([]);
    setError("");
    setStatusLabel("");
  }

  async function sendMessage(text: string) {
    const prompt = text.trim();
    if (!prompt || streaming) return;
    setError("");
    setInput("");
    setStreaming(true);
    setStatusLabel("正在思考…");

    const userMsgId = `u-${Date.now()}`;
    const aiMsgId = `a-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, sender: "USER", content: prompt },
      { id: aiMsgId, sender: "ASSISTANT", content: "", toolCalls: [], citations: [], cards: [] },
    ]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(activeId ? { conversationId: activeId } : {}),
          message: prompt,
        }),
        signal: ctrl.signal,
      });

      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? `请求失败（${res.status}）`);
      }
      if (!res.body) throw new Error("未收到流式响应");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith("data:")) continue;
          let ev: AgentStreamEvent;
          try {
            ev = JSON.parse(line.slice(5).trim()) as AgentStreamEvent;
          } catch {
            continue;
          }
          if (ev.type === "meta") {
            setActiveId(ev.conversationId);
          } else if (ev.type === "tool_start") {
            setStatusLabel(`正在${ev.label}…`);
          } else if (ev.type === "tool_end") {
            setStatusLabel("正在整理分析…");
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId
                  ? { ...m, toolCalls: [...(m.toolCalls ?? []), { name: ev.name, label: ev.label, summary: ev.summary }] }
                  : m
              )
            );
          } else if (ev.type === "card") {
            setMessages((prev) =>
              prev.map((m) => (m.id === aiMsgId ? { ...m, cards: [...(m.cards ?? []), ev.card] } : m))
            );
          } else if (ev.type === "citations") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId ? { ...m, citations: [...(m.citations ?? []), ...ev.citations] } : m
              )
            );
          } else if (ev.type === "delta") {
            setMessages((prev) =>
              prev.map((m) => (m.id === aiMsgId ? { ...m, content: m.content + ev.text } : m))
            );
          } else if (ev.type === "error") {
            setError(ev.message);
          } else if (ev.type === "done") {
            setMessages((prev) =>
              prev.map((m) => (m.id === aiMsgId ? { ...m, id: ev.messageId, model: ev.model } : m))
            );
          }
        }
      }
      void loadConversations();
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") {
        setError(e instanceof Error ? e.message : "对话失败");
      }
    } finally {
      setStreaming(false);
      setStatusLabel("");
      abortRef.current = null;
    }
  }

  const starters = STARTER_PROMPTS[role];

  return (
    <div className={mode === "page" ? "grid gap-4 lg:grid-cols-4" : "flex h-full flex-col"}>
      {mode === "page" && (
        <aside className="card flex h-[min(640px,74vh)] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="display text-[13.5px] text-ink">会话历史</span>
            <button type="button" className="btn btn-primary py-1 text-[11px]" onClick={startNew}>
              ＋ 新对话
            </button>
          </div>
          <div className="flex-1 divide-y divide-line overflow-y-auto">
            {conversations.length === 0 ? (
              <p className="px-4 py-8 text-center text-[11.5px] text-sub">暂无历史对话</p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] ${
                    activeId === c.id ? "bg-brand-soft/60 text-ink" : "text-body hover:bg-well/60"
                  }`}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left font-medium"
                    onClick={() => void selectConversation(c.id)}
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    className="shrink-0 text-[10.5px] text-sub hover:text-grade-fail"
                    onClick={() => void deleteConversation(c.id)}
                    aria-label="删除会话"
                  >
                    删
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      <div
        className={
          mode === "page"
            ? "card flex h-[min(640px,74vh)] flex-col overflow-hidden lg:col-span-3"
            : "flex min-h-0 flex-1 flex-col overflow-hidden"
        }
      >
        {mode === "drawer" && (
          <div className="flex items-center justify-between gap-2 border-b border-line bg-well/40 px-3.5 py-2">
            <select
              aria-label="切换会话"
              className="min-w-0 flex-1 rounded-btn border border-line bg-card px-2 py-1 text-[11.5px] text-ink"
              value={activeId ?? ""}
              onChange={(e) => (e.target.value ? void selectConversation(e.target.value) : startNew())}
            >
              <option value="">新对话</option>
              {conversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost py-1 text-[11px]" onClick={startNew}>
              新对话
            </button>
          </div>
        )}

        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="rounded-btn border border-line bg-well/50 p-4">
                <p className="display text-[14px] text-ink">
                  {role === "STUDENT"
                    ? "体测与学习智能助手"
                    : role === "TEACHER"
                    ? "体育教研与教学数据分析助手"
                    : "全校体测与审计监管助手"}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
                  已连接你的权限范围数据与共享知识库（支持向量 + 关键词混合检索）。你可以直接提问，或点下方快捷指令：
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {starters.map((s) => (
                  <button
                    key={s.title}
                    type="button"
                    className="rounded-btn border border-line bg-card p-3 text-left transition-colors hover:border-brand-line hover:bg-brand-soft/30"
                    onClick={() => void sendMessage(s.prompt)}
                  >
                    <p className="text-[12px] font-semibold text-ink">{s.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-sub">{s.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col gap-2 ${m.sender === "USER" ? "items-end" : "items-start"}`}
              >
                <div
                  className={
                    m.sender === "USER"
                      ? "max-w-[85%] rounded-card bg-brand px-3.5 py-2.5 text-[12.5px] leading-relaxed text-white"
                      : "w-full min-w-0 space-y-2.5 rounded-card border border-line bg-card px-4 py-3 text-[12.5px] leading-relaxed text-ink"
                  }
                >
                  {m.sender === "ASSISTANT" && m.toolCalls && m.toolCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.toolCalls.map((t, i) => (
                        <span key={i} className="tag border-line bg-well text-[10.5px] text-sub">
                          {t.label}：{t.summary}
                        </span>
                      ))}
                    </div>
                  )}

                  {m.sender === "ASSISTANT" && m.cards && m.cards.length > 0 && (
                    <div className="space-y-2">
                      {m.cards.map((c, i) => (
                        <CardView key={i} card={c} />
                      ))}
                    </div>
                  )}

                  {m.sender === "USER" ? (
                    <div className="whitespace-pre-wrap break-words">{m.content}</div>
                  ) : m.content ? (
                    <MarkdownContent
                      content={m.content}
                      citations={m.citations}
                      onCitationClick={(idx) => {
                        const key = `${m.id}-${idx}`;
                        setExpandedCite((prev) => (prev === key ? null : key));
                      }}
                    />
                  ) : streaming ? (
                    <span className="text-sub">…</span>
                  ) : null}

                  {m.sender === "ASSISTANT" && m.citations && m.citations.length > 0 && (
                    <div className="border-t border-line pt-2">
                      <p className="mb-1.5 text-[10.5px] font-semibold text-sub">参考知识库来源</p>
                      <div className="flex flex-wrap gap-1.5">
                        {m.citations.map((c) => {
                          const key = `${m.id}-${c.index}`;
                          const open = expandedCite === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              className="tag border-brand-line bg-brand-soft/40 text-left text-[10.5px] text-brand"
                              onClick={() => setExpandedCite(open ? null : key)}
                            >
                              [{c.index}] {c.fileName}
                              {c.section ? ` · ${c.section}` : ""}
                            </button>
                          );
                        })}
                      </div>
                      {m.citations.map((c) => {
                        const key = `${m.id}-${c.index}`;
                        if (expandedCite !== key) return null;
                        return (
                          <div key={`exp-${key}`} className="mt-2 rounded-btn border border-line bg-well/60 p-2.5 text-[11px] text-body">
                            <p className="mb-1 font-semibold text-ink">
                              [{c.index}] {c.fileName}（{c.matchType}）
                            </p>
                            <p className="whitespace-pre-wrap">{c.excerpt}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.sender === "ASSISTANT" && m.content && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        className="text-[10.5px] text-sub hover:text-ink"
                        onClick={() => {
                          void navigator.clipboard.writeText(m.content);
                          setCopiedId(m.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }}
                      >
                        {copiedId === m.id ? "已复制" : "复制"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-line bg-well/30 px-4 py-3">
          {statusLabel && <p className="mb-1.5 text-[11px] text-brand">{statusLabel}</p>}
          {error && <p className="mb-1.5 text-[11px] text-grade-fail">{error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2"
          >
            <input
              className="input flex-1"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入问题，如「分析最近成绩短板」或「检索评分细则」…"
              disabled={streaming}
            />
            {streaming ? (
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                onClick={() => abortRef.current?.abort()}
              >
                停止
              </button>
            ) : (
              <button type="submit" className="btn btn-primary shrink-0" disabled={!input.trim()}>
                发送
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
