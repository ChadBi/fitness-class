import { logoutAction } from "@/app/login/actions";
import type { Role } from "@prisma/client";
import type { IconName } from "./icons";
import { Icon } from "./icons";
import { NavRail, MobileTabs } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";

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
  return (
    <div className="flex min-h-screen">
      {/* 侧边栏：深色，与浅色内容区形成强对比。层级靠明暗，不靠阴影 */}
      <aside className="fixed inset-y-0 left-0 hidden w-[212px] flex-col bg-rail md:flex print:hidden">
        <div className="flex items-center gap-2.5 px-4 py-5">
          <div className="num flex h-9 w-9 items-center justify-center rounded-[7px] bg-brand-dark text-[19px] leading-none text-white">
            体
          </div>
          <div className="leading-tight">
            <div className="display text-[15px] text-ink">体测管理</div>
            <div className="mt-0.5 text-[10.5px] text-rail-dim">江南大学 · 大学组</div>
          </div>
        </div>

        <NavRail items={nav} />

        <div className="border-t border-rail-line p-3">
          <div className="mb-2 px-1">
            <div className="truncate text-[12.5px] font-semibold text-ink">{userName}</div>
            <div className="text-[10.5px] text-rail-dim">{ROLE_LABEL[role]}</div>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-btn border border-rail-line px-2.5 py-1.5
                         text-[11.5px] font-semibold text-rail-text transition-colors
                         hover:border-rail-dim hover:text-ink"
            >
              <Icon name="logout" size={13} />
              退出登录
            </button>
          </form>
        </div>
      </aside>

      {/* 主区 */}
      <div className="min-w-0 flex-1 md:pl-[212px] print:pl-0">
        <header className="sticky top-0 z-10 border-b border-line bg-canvas/90 backdrop-blur print:hidden">
          <div className="flex items-center justify-between px-5 py-3 md:px-8">
            <div className="flex items-center gap-2.5">
              {/* 品牌竖条：每页都出现一次，是最省成本的品牌信号 */}
              <span className="h-5 w-[3px] rounded-full bg-brand" />
              <div>
                <h1 className="display text-[16px] leading-tight text-ink">
                  {ROLE_LABEL[role]}工作台
                </h1>
                {subtitle && <p className="mt-0.5 text-[11.5px] text-sub">{subtitle}</p>}
              </div>
            </div>
            <div className="flex items-center gap-3">
              {actions}
              <ThemeToggle />
              <div className="flex items-center gap-2 md:hidden">
                <span className="text-[11.5px] text-sub">{userName}</span>
              <form action={logoutAction}>
                <button type="submit" className="text-[11.5px] font-semibold text-brand">
                  退出
                </button>
              </form>
              </div>
            </div>
          </div>
        </header>

        {/* 移动端留出底部标签栏的高度 */}
        <main className="px-5 py-6 pb-24 md:px-8 md:py-7 md:pb-7 print:px-0 print:py-0">
          {children}
        </main>
      </div>

      <MobileTabs items={nav} />
    </div>
  );
}
