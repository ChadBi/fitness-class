"use client";

/**
 * 实时动作提示。
 *
 * 每条提示都带具体角度差，学生能自己判断「差 24° 是什么概念」。
 * 没有超阈值偏差时明确显示「保持」，而不是留一片空白让人以为系统挂了。
 */

import type { LiveHint } from "@/lib/pose/live";

export interface LiveFeedbackProps {
  hints: LiveHint[];
  /** 当前是否在识别中；false 时显示等待提示 */
  active: boolean;
  /** 是否检测到人体 */
  detected: boolean;
}

export function LiveFeedback({ hints, active, detected }: LiveFeedbackProps) {
  if (!active) {
    return (
      <div className="card px-3.5 py-3">
        <div className="text-[10.5px] font-semibold tracking-[0.04em] text-sub">实时提示</div>
        <p className="mt-1.5 text-[12.5px] text-sub">开始训练后这里会显示逐帧的偏差提示。</p>
      </div>
    );
  }

  if (!detected) {
    return (
      <div className="card px-3.5 py-3">
        <div className="text-[10.5px] font-semibold tracking-[0.04em] text-sub">实时提示</div>
        <p className="mt-1.5 text-[12.5px] text-grade-pass">
          没有检测到人体。请后退到 2.5–3 米，让全身进入画面。
        </p>
      </div>
    );
  }

  return (
    <div className="card px-3.5 py-3">
      <div className="text-[10.5px] font-semibold tracking-[0.04em] text-sub">实时提示</div>
      {hints.length === 0 ? (
        <p className="mt-1.5 text-[12.5px] text-grade-excellent">
          当前姿态与标准基本一致，保持住。
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {hints.map((h) => (
            <li
              key={h.joint}
              className={`text-[12.5px] leading-snug ${
                h.level === "bad" ? "text-grade-fail" : "text-grade-pass"
              }`}
            >
              · {h.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
