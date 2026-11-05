"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUserPage } from "@/lib/auth/guards";
import { changeOwnPassword } from "@/lib/auth/change-password";

/** 学生端改密：成功后回到 /me/settings，并解除强制改密状态 */
export async function changeMyPassword(formData: FormData) {
  const session = await requireUserPage();
  const r = await changeOwnPassword(session.uid, formData);

  if (!r.ok) redirect(`/me/settings?pw=${r.code}`);

  revalidatePath("/me/settings");
  redirect("/me/settings?pw=ok");
}
