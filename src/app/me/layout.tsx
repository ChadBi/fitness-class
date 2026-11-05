import { requireStudentPage } from "@/lib/auth/guards";

/** 鉴权放在 layout 里，避免被 loading.tsx 的 Suspense 边界挡住 redirect（见 app/teacher/layout.tsx 说明） */
export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  await requireStudentPage();
  return children;
}
