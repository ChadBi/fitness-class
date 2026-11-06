import { AppShell, type NavItem } from "@/components/app-shell";
import { readSession } from "@/lib/auth/session";
import type { Role } from "@prisma/client";

/**
 * 骨架屏基础块。
 * 尺寸用 class 控制，避免内联 style 撑开布局。
 */
export function Sk({ className = "" }: { className?: string }) {
  return <div className={`sk ${className}`} />;
}

/**
 * 指标条骨架：与 StatStrip 同一套网格与分隔线，
 * 每格 px-5 py-4、数字位 34px 高，加载完成时不跳动。
 */
export function SkStats({ n = 4 }: { n?: number }) {
  return (
    <div
      className={`card mb-6 grid overflow-hidden divide-y divide-line sm:grid-cols-2 md:divide-y-0 ${
        n >= 4 ? "md:grid-cols-4" : "md:grid-cols-3"
      }`}
    >
      {Array.from({ length: n }).map((_, i) => (
        <div
          key={i}
          className={`relative px-5 py-4 ${i > 0 ? "md:border-l md:border-line" : ""} ${
            i % 2 === 1 ? "sm:border-l sm:border-line" : ""
          }`}
        >
          <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand/30 to-transparent" />
          <Sk className="mt-[3px] h-2.5 w-14" />
          <Sk className="mt-3 h-[34px] w-24" />
          <Sk className="mt-2 h-2 w-20" />
        </div>
      ))}
    </div>
  );
}

/** 表格骨架：表头与 .th 同底色、同内边距 */
export function SkTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex gap-4 bg-well px-3 py-[13px]">
        {Array.from({ length: cols }).map((_, i) => (
          <Sk key={i} className="h-2.5 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-4 border-t border-line px-3 py-3">
          {Array.from({ length: cols }).map((_, c) => (
            <Sk key={c} className={`h-3 flex-1 ${c === 0 ? "max-w-[80px]" : ""}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** 标题骨架 */
export function SkTitle({ className = "" }: { className?: string }) {
  return <Sk className={`h-3.5 w-32 ${className}`} />;
}

/**
 * 带完整外壳的骨架屏。
 *
 * 直接复用 AppShell，所以侧边栏、导航、用户信息都和真实页面一模一样，
 * 加载完成时只有内容区替换，不会出现整页闪一下。
 */
export async function SkeletonShell({
  role,
  nav,
  subtitle,
  children,
}: {
  role: Role;
  nav: NavItem[];
  subtitle?: string;
  children: React.ReactNode;
}) {
  // 只解 JWT，不查库，几十微秒
  const session = await readSession();

  return (
    <AppShell role={role} userName={session?.name ?? ""} subtitle={subtitle} nav={nav}>
      <div aria-busy="true" aria-live="polite">
        <span className="sr-only">加载中</span>
        {children}
      </div>
    </AppShell>
  );
}
