"use client";

import { useFormStatus } from "react-dom";

/**
 * 表单提交按钮：提交期间显示转圈 + 文案替换 + 禁用。
 *
 * AI 生成要 10–20 秒，没有反馈用户会以为没点上、反复点击。
 * useFormStatus 必须在 <form> 内部的子组件里调用，所以单独拆成客户端组件。
 */
export function SubmitButton({
  children,
  pendingText = "处理中…",
  className = "btn-primary",
  spinner = true,
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  spinner?: boolean;
}) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} className={className} aria-busy={pending}>
      {pending && spinner && (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          className="animate-spin"
          aria-hidden="true"
        >
          <path d="M12 3a9 9 0 1 0 9 9" />
        </svg>
      )}
      {pending ? pendingText : children}
    </button>
  );
}
