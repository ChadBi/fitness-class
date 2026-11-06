"use client";

/**
 * 实时动作提示。
 *
 * 每条提示都带具体角度差，学生能自己判断「差 24° 是什么概念」。
 * 没有超阈值偏差时明确显示「保持」，而不是留一片空白让人以为系统挂了。
 */

import type { ReactNode } from "react";
import type { LiveHint } from "@/lib/pose/live";

export interface LiveFeedbackProps {
  hints: LiveHint[];
  /** 当前是否在识别中；false 时显示等待提示 */
  active: boolean;
  /** 是否检测到人体 */
  detected: boolean;
}

type Status = "idle" | "lost" | "ok" | "warn" | "bad";

const DOT: Record<Status, string> = {
  idle: "bg-sub/60",
  lost: "bg-grade-pass",
  ok: "bg-grade-excellent shadow-[0_0_6px_currentColor] text-grade-excellent",
  warn: "bg-grade-pass shadow-[0_0_6px_currentColor] text-grade-pass",
  bad: "bg-grade-fail shadow-[0_0_6px_currentColor] text-grade-fail",
};

/** 卡片外壳：标题旁的状态点让学生余光就能看到「对 / 偏 / 丢人」 */
function Shell({ status, children }: { status: Status; children: ReactNode }) {
  return (
    <div className="card surface-glass px-3.5 py-3 shadow-pop">
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-300 ${DOT[status]} ${
            status === "lost" ? "animate-pulse" : ""
          }`}
        />
        <div className="eyebrow">实时提示</div>
      </div>
      {children}
    </div>
  );
}

export function LiveFeedback({ hints, active, detected }: LiveFeedbackProps) {
  if (!active) {
    return (
      <Shell status="idle">
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-sub">开始训练后这里会显示逐帧的偏差提示。</p>
      </Shell>
    );
  }

  if (!detected) {
    return (
      <Shell status="lost">
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-grade-pass">
          没有检测到人体。请后退到 2.5–3 米，让全身进入画面。
        </p>
      </Shell>
    );
  }

  const worst: Status = hints.some((h) => h.level === "bad") ? "bad" : hints.length > 0 ? "warn" : "ok";

  return (
    <Shell status={worst}>
      {hints.length === 0 ? (
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-grade-excellent">
          当前姿态与标准基本一致，保持住。
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {hints.map((h) => (
            <li
              key={h.joint}
              className={`flex items-start gap-2 text-[12.5px] leading-snug ${
                h.level === "bad" ? "text-grade-fail" : "text-grade-pass"
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-[6px] h-1 w-2.5 shrink-0 rounded-full ${
                  h.level === "bad" ? "bg-grade-fail" : "bg-grade-pass"
                }`}
              />
              <span>{h.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
