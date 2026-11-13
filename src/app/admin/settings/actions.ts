"use server";

import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/auth/guards";
import { changeOwnPassword } from "@/lib/auth/change-password";
import { pingAI } from "@/lib/ai/client";

/** AI 连通性自检：仅管理员可触发 */
export async function testAIConnection() {
  await requireAdminPage();
  const r = await pingAI();
  const q = new URLSearchParams({
    ai: r.ok ? "ok" : "err",
    ms: String(r.ms),
    msg: r.message.slice(0, 160),
  });
  redirect(`/admin/settings?${q.toString()}`);
}

export async function changePassword(formData: FormData) {
  const session = await requireAdminPage();
  const r = await changeOwnPassword(session.uid, formData);
  if (!r.ok) redirect(`/admin/settings?pw=${r.code}`);
  redirect("/admin/settings?pw=ok");
}
