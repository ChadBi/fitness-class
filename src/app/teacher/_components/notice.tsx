/**
 * 教师端页面顶部的操作结果提示条。
 * 放在 _components（私有目录，不参与路由），只给 teacher 下的页面用；样式全部来自 globals.css 的 .notice-*。
 */
export function Notice({
  ok,
  children,
  className = "",
}: {
  ok: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div role={ok ? "status" : "alert"} className={`${ok ? "notice-ok" : "notice-err"} ${className}`}>
      <NoticeIcon ok={ok} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function NoticeIcon({ ok }: { ok: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-[2px] shrink-0"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      {ok ? <path d="M8.5 12.5l2.3 2.3 4.7-5" /> : <path d="M12 7.5v5.5M12 16.5v.01" />}
    </svg>
  );
}
