/** 管理员知识库统一进入完整工作台：可管理公共与全部教师私有文档。 */
import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function AdminKbPage() {
  await requireAdminPage();
  redirect("/teacher/kb");
}
