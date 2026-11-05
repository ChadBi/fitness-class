"use client";

import { useEffect, useState } from "react";

/**
 * 明暗切换。
 *
 * 默认深色。选择存 localStorage，layout 里的内联脚本在首帧前就把 class 打上，
 * 避免刷新时先闪一下深色再变浅色。
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [light, setLight] = useState(false);

  useEffect(() => {
    setLight(document.documentElement.classList.contains("light"));
  }, []);

  const toggle = () => {
    const next = !light;
    setLight(next);
    document.documentElement.classList.toggle("light", next);
    try {
      localStorage.setItem("theme", next ? "light" : "dark");
    } catch {
      /* 隐私模式写不进去，忽略 */
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={light ? "切换到深色" : "切换到浅色"}
      title={light ? "切换到深色" : "切换到浅色"}
      className={`flex h-7 w-7 items-center justify-center rounded-btn border border-line text-sub
                  transition-colors hover:border-line-strong hover:text-ink ${className}`}
    >
      {light ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
        </svg>
      )}
    </button>
  );
}
