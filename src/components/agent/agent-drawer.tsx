"use client";

/**
 * 全局右下角悬浮智能体抽屉：
 *  - 全站任意登录页面随时呼出（在独立 AI 助手页面上自动隐藏避免重复）
 *  - 支持一键跳转「独立页打开」获得完整多会话工作区
 */
import type { Role } from "@prisma/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { AgentChat } from "./agent-chat";

function agentPathFor(role: Role): string {
  if (role === "TEACHER") return "/teacher/agent";
  if (role === "ADMIN") return "/admin/agent";
  return "/me/agent";
}

export function AgentDrawer({ role }: { role: Role }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const pageHref = agentPathFor(role);
  if (pathname === pageHref) return null;

  return (
    <div className="print:hidden">
      {open && (
        <div
          className="fixed bottom-20 right-4 z-50 flex h-[min(620px,80vh)] w-[min(440px,calc(100vw-2rem))] flex-col overflow-hidden rounded-card border border-line bg-card shadow-2xl md:bottom-20 md:right-6"
          role="dialog"
          aria-label="AI 智能助手"
        >
          <div className="flex items-center justify-between border-b border-line bg-well/60 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-btn bg-brand text-white">
                <Icon name="agent" size={14} />
              </span>
              <span className="display text-[13.5px] text-ink">AI 智能助手</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Link
                href={pageHref}
                className="text-[11px] font-semibold text-brand hover:underline"
                onClick={() => setOpen(false)}
              >
                全屏打开 →
              </Link>
              <button
                type="button"
                className="rounded-btn px-1.5 py-0.5 text-[12px] text-sub hover:bg-well hover:text-ink"
                onClick={() => setOpen(false)}
                aria-label="收起助手"
              >
                ✕
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1">
            <AgentChat role={role} mode="drawer" />
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full bg-brand px-4 py-2.5 text-[12.5px] font-semibold text-white shadow-glow transition-transform hover:scale-[1.03] md:bottom-5 md:right-6"
        aria-label={open ? "关闭 AI 助手" : "打开 AI 助手"}
      >
        <Icon name="agent" size={16} />
        <span>{open ? "收起助手" : "AI 助手"}</span>
      </button>
    </div>
  );
}
