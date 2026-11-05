import { requireTeacherPage } from "@/lib/auth/guards";

/** 班级归属校验放在这里，保证越权时能正常返回 307 跳转（见 app/teacher/layout.tsx 的说明） */
export default async function ClassLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ classId: string }>;
}) {
  const { classId } = await params;
  await requireTeacherPage(classId);
  return children;
}
