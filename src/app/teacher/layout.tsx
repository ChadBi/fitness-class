import { requireTeacherPage } from "@/lib/auth/guards";

/**
 * 鉴权放在 layout 里，而不是只放在页面里。
 *
 * 页面被 loading.tsx 的 Suspense 边界包住，一旦页面内才调用 redirect()，
 * 外壳已经流式发出去了，Next 发不出 307，只能退化成 200 + 错误页。
 * layout 在边界之外，redirect 能正常返回 307。
 * 页面里的守卫保留，作为纵深防御。
 */
export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  await requireTeacherPage();
  return children;
}
