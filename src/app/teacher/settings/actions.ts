"use server";

import { redirect } from "next/navigation";
import { requireTeacherPage } from "@/lib/auth/guards";
import { changeOwnPassword } from "@/lib/auth/change-password";

/** 教师端只保留必要的账号操作；AI 配置已收归 /admin/settings */
export async function changePassword(formData: FormData) {
  const session = await requireTeacherPage();
  const r = await changeOwnPassword(session.uid, formData);
  if (!r.ok) redirect(`/teacher/settings?pw=${r.code}`);
  redirect("/teacher/settings?pw=ok");
}
