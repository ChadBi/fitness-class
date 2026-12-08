import { logoutAction } from "@/app/login/actions";
import type { Role } from "@prisma/client";
import type { IconName } from "./icons";
import { Icon } from "./icons";
import { NavRail, MobileTabs } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";
import { AgentDrawer } from "./agent/agent-drawer";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** 尚未实现的入口：置灰不可点，避免死链 */
  planned?: boolean;
}

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "管理员",
  TEACHER: "教师",
  STUDENT: "学生",
};

export function AppShell({
  role,
  userName,
  subtitle,
  nav,
  actions,
  children,
}: {
  role: Role;
  userName: string;
  subtitle?: string;
  nav: NavItem[];
  /** 头部右侧的操作按钮（如「新建班级」），不传则不占位 */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const initial = userName.trim().slice(0, 1) || "·";

  return (
    <div className="flex min-h-screen">
      {/* 侧边栏：比内容区暗一档，右侧一条发丝线 + 顶部主色光晕 */}
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[224px] flex-col overflow-hidden border-r border-rail-line bg-rail md:flex print:hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 -top-24 h-56 w-72 rounded-full bg-glow/20 blur-3xl"
        />
        <div className="relative flex items-center gap-3 px-5 pb-5 pt-6">
          <div className="num relative flex h-10 w-10 items-center justify-center rounded-[11px] bg-gradient-to-br from-brand to-brand-dark text-[21px] leading-none text-white shadow-glow">
            体
            <span className="absolute inset-0 rounded-[11px] ring-1 ring-inset ring-white/25" />
          </div>
          <div className="leading-tight">
            <div className="display-brand text-[18px] leading-none">体测管理</div>
            <div className="mt-1 text-[10.5px] text-rail-dim">江南大学 · 大学组</div>
          </div>
        </div>

        <div className="relative px-5 pb-1.5 pt-1">
          <span className="eyebrow text-rail-dim">导航</span>
        </div>
        <NavRail items={nav} />

        <div className="relative m-3 rounded-card border border-rail-line bg-rail-soft/50 p-3">
          <div className="mb-2.5 flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[13px] font-bold text-brand ring-1 ring-brand-line">
              {initial}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-semibold text-ink">{userName}</div>
              <div className="text-[10.5px] text-rail-dim">{ROLE_LABEL[role]}</div>
            </div>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-btn border border-rail-line px-2.5 py-1.5
                         text-[11.5px] font-semibold text-rail-text transition-colors duration-200
                         hover:border-grade-line-fail hover:bg-grade-soft-fail hover:text-grade-fail"
            >
              <Icon name="logout" size={13} />
              退出登录
            </button>
          </form>
        </div>
      </aside>

      {/* 主区 */}
      <div className="min-w-0 flex-1 md:pl-[224px] print:pl-0">
        <header className="surface-glass sticky top-0 z-10 border-b border-line/70 print:hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 md:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {/* 品牌竖条：每页都出现一次，是最省成本的品牌信号 */}
              <span className="h-7 w-[3px] shrink-0 rounded-full bg-gradient-to-b from-brand to-track shadow-glow" />
              <div className="min-w-0">
                <h1 className="display truncate text-[17px] leading-tight text-ink">
                  {ROLE_LABEL[role]}工作台
                </h1>
                {subtitle && <p className="mt-0.5 truncate text-[11.5px] text-sub">{subtitle}</p>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {actions}
              <ThemeToggle />
              <div className="flex items-center gap-2 md:hidden">
                <span className="max-w-[6em] truncate text-[11.5px] text-sub">{userName}</span>
                <form action={logoutAction}>
                  <button type="submit" className="text-[11.5px] font-semibold text-brand">
                    退出
                  </button>
                </form>
              </div>
            </div>
          </div>
        </header>

        {/* 移动端留出底部标签栏的高度；直接子元素依次淡入 */}
        <main className="reveal-stagger px-5 py-6 pb-28 md:px-8 md:py-8 md:pb-10 print:px-0 print:py-0">
          {children}
        </main>
      </div>

      <MobileTabs items={nav} />
      <AgentDrawer role={role} />
    </div>
  );
}
