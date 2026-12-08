/**
 * 线性图标集（16px 网格，stroke 1.75）
 *
 * 换掉原来的 ▤ ◎ ✎ ⇪ ⚙ 这类 unicode 字符：
 * 字符图标在不同字体下字形不一、大小对不齐，是「凑合」的信号。
 */

export type IconName =
  | "classes"
  | "overview"
  | "entry"
  | "import"
  | "settings"
  | "advice"
  | "admin"
  | "users"
  | "demo"
  | "aerobics"
  | "exam"
  | "kb"
  | "agent"
  | "logout";

const PATHS: Record<IconName, React.ReactNode> = {
  exam: (
    <>
      <path d="M5.5 4.5h11A1.5 1.5 0 0 1 18 6v13.5H7A1.5 1.5 0 0 1 5.5 18z" />
      <path d="M8.5 9h6M8.5 12.5h6" />
      <path d="M8.5 16h3" />
    </>
  ),
  kb: (
    <>
      <path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h11.5v16H7a2.5 2.5 0 0 0-2.5 2.5z" />
      <path d="M7 15.5h11.5" />
      <path d="M9 7.5h6.5M9 11h4.5" />
    </>
  ),
  agent: (
    <>
      <path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16H10l-4.5 3.5V16H7a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M9 9.5h.01M12 9.5h.01M15 9.5h.01" />
    </>
  ),
  classes: (
    <>
      <rect x="3.5" y="4.5" width="7" height="6" rx="1.2" />
      <rect x="13.5" y="4.5" width="7" height="6" rx="1.2" />
      <rect x="3.5" y="13.5" width="7" height="6" rx="1.2" />
      <rect x="13.5" y="13.5" width="7" height="6" rx="1.2" />
    </>
  ),
  overview: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 3.8v3.4M12 16.8v3.4M3.8 12h3.4M16.8 12h3.4" />
    </>
  ),
  entry: (
    <>
      <path d="M4 20h16" />
      <path d="M15.6 4.6a2 2 0 0 1 2.8 2.8L9.4 16.4l-3.8.9.9-3.8z" />
    </>
  ),
  import: (
    <>
      <path d="M12 15.5V4.2" />
      <path d="M7.4 8.6 12 4l4.6 4.6" />
      <path d="M4.5 19.8h15" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3" />
      <circle cx="15" cy="7" r="2" />
      <path d="M4 17h3M11 17h9" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  advice: (
    <>
      <path d="M12 3.5l1.7 4.9 4.8 1.6-4.8 1.6L12 16.5l-1.7-4.9L5.5 10l4.8-1.6z" />
      <path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
    </>
  ),
  admin: (
    <>
      <path d="M5 20V11.5" />
      <path d="M12 20V4.5" />
      <path d="M19 20v-5.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9.5" cy="8.5" r="3.2" />
      <path d="M3.5 19.5c0-3.1 2.7-5.2 6-5.2s6 2.1 6 5.2" />
      <path d="M16.2 6.1a3.2 3.2 0 0 1 0 6.1" />
      <path d="M17.4 14.6c2.1.5 3.6 2.1 3.6 4.4" />
    </>
  ),
  demo: (
    <>
      <path d="M9.5 3.5h5" />
      <path d="M10.5 3.5v5.2L5.6 17a2 2 0 0 0 1.7 3h9.4a2 2 0 0 0 1.7-3l-4.9-8.3V3.5" />
      <path d="M7.4 14.5h9.2" />
    </>
  ),
  logout: (
    <>
      <path d="M14.5 4.5h3.2a1.8 1.8 0 0 1 1.8 1.8v11.4a1.8 1.8 0 0 1-1.8 1.8h-3.2" />
      <path d="M10 8.5 6.5 12l3.5 3.5" />
      <path d="M6.5 12h8" />
    </>
  ),
  // 一个双臂上举的人形，与「健美操」直接对应
  aerobics: (
    <>
      <circle cx="12" cy="4.6" r="1.85" />
      <path d="M12 6.6v6" />
      <path d="M12 9.1 6.2 7.4" />
      <path d="M12 9.1l5.8-1.7" />
      <path d="M12 12.6 9 19.4" />
      <path d="M12 12.6l3 6.8" />
    </>
  ),
};

export function Icon({
  name,
  size = 16,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
