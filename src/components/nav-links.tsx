"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import type { NavItem } from "./app-shell";

/**
 * 导航需要知道当前在哪一页才能高亮。
 * 单独拆成客户端组件，只让这一小块进客户端包，页面本身仍全在服务端渲染。
 */
function useActiveHref(items: NavItem[]) {
  const pathname = usePathname();
  // 最长前缀匹配：/teacher/x/entry 应该点亮「成绩录入」而不是「班级总览」
  const matched = items
    .filter((i) => !i.planned && (pathname === i.href || pathname.startsWith(i.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return { pathname, activeHref: matched?.href };
}

/** 桌面端：竖排导航，当前项左侧发光竖条 + 主色半透明底 */
export function NavRail({ items }: { items: NavItem[] }) {
  const { activeHref } = useActiveHref(items);

  return (
    <nav className="relative flex-1 space-y-0.5 overflow-y-auto px-3 pt-1">
      {items.map((item) => {
        if (item.planned) {
          return (
            <span
              key={item.href}
              className="flex cursor-default items-center gap-2.5 rounded-btn px-3 py-2 text-[13px] text-rail-dim"
            >
              <Icon name={item.icon} />
              <span className="flex-1">{item.label}</span>
              <span className="rounded-[4px] border border-rail-line px-1 text-[9.5px] font-bold">
                待建
              </span>
            </span>
          );
        }

        const active = item.href === activeHref;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`group relative flex items-center gap-2.5 rounded-btn px-3 py-2 text-[13px] transition-all duration-200 ${
              active
                ? "bg-gradient-to-r from-brand/[0.16] to-brand/[0.04] font-semibold text-ink ring-1 ring-inset ring-brand/20"
                : "font-medium text-rail-text hover:bg-rail-soft hover:text-ink"
            }`}
          >
            <span
              className={`absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand transition-all duration-300 ${
                active ? "opacity-100 shadow-[0_0_12px_rgb(var(--c-glow)/0.8)]" : "scale-y-0 opacity-0"
              }`}
            />
            <span
              className={`transition-colors duration-200 ${
                active ? "text-brand" : "text-rail-dim group-hover:text-rail-text"
              }`}
            >
              <Icon name={item.icon} />
            </span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** 移动端：底部标签栏。学生基本都在手机上看 */
export function MobileTabs({ items }: { items: NavItem[] }) {
  const { activeHref } = useActiveHref(items);
  const shown = items.filter((i) => !i.planned).slice(0, 4);

  return (
    <nav className="surface-glass fixed inset-x-0 bottom-0 z-20 flex border-t border-line/70 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      {shown.map((item) => {
        const active = item.href === activeHref;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10.5px] transition-colors ${
              active ? "font-bold text-brand" : "font-medium text-sub"
            }`}
          >
            <span
              className={`absolute top-0 h-[2px] w-8 rounded-b-full bg-brand transition-opacity ${
                active ? "opacity-100 shadow-[0_0_10px_rgb(var(--c-glow)/0.9)]" : "opacity-0"
              }`}
            />
            <Icon name={item.icon} size={18} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
