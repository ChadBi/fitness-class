import type { NavItem } from "@/components/app-shell";

/** 教师端导航：进入某个班级后，才显示该班的总览、录入与导入 */
export function teacherNav(classId?: string): NavItem[] {
  const items: NavItem[] = [{ href: "/teacher", label: "我的班级", icon: "classes" }];
  if (classId) {
    items.push(
      { href: `/teacher/${classId}`, label: "班级总览", icon: "overview" },
      { href: `/teacher/${classId}/entry`, label: "成绩录入", icon: "entry" },
      { href: `/teacher/${classId}/import`, label: "历史导入", icon: "import" },
      { href: `/teacher/${classId}/manage`, label: "名单与批次", icon: "settings" }
    );
  }
  items.push(
    { href: "/teacher/exam", label: "考试与题库", icon: "exam" },
    { href: "/teacher/kb", label: "知识库", icon: "kb" },
    { href: "/teacher/agent", label: "AI 助手", icon: "agent" },
    { href: "/teacher/aerobics", label: "健美操训练", icon: "aerobics" },
    { href: "/teacher/settings", label: "设置", icon: "settings" }
  );
  return items;
}

export const studentNav: NavItem[] = [
  { href: "/me", label: "我的成绩", icon: "overview" },
  { href: "/me/exam", label: "我的考试", icon: "exam" },
  { href: "/me/aerobics", label: "健美操训练", icon: "aerobics" },
  { href: "/me/advice", label: "我的建议", icon: "advice" },
  { href: "/me/agent", label: "AI 助手", icon: "agent" },
  { href: "/me/settings", label: "账号设置", icon: "settings" },
];

export const adminNav: NavItem[] = [
  { href: "/admin", label: "全局总览", icon: "admin" },
  { href: "/teacher", label: "教学工作台", icon: "classes" },
  { href: "/admin/teachers", label: "教师管理", icon: "users" },
  { href: "/admin/audit", label: "操作审计", icon: "overview" },
  { href: "/admin/demo", label: "演示数据", icon: "demo" },
  { href: "/admin/exam", label: "考试管理", icon: "exam" },
  { href: "/admin/kb", label: "知识库管理", icon: "kb" },
  { href: "/admin/agent", label: "AI 助手", icon: "agent" },
  { href: "/admin/settings", label: "系统设置", icon: "settings" },
];
