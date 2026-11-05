"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUserPage } from "@/lib/auth/guards";
import { hashPassword } from "@/lib/auth/password";
import { changeOwnPassword } from "@/lib/auth/change-password";
import { pingAI } from "@/lib/ai/client";

export async function testAIConnection() {
  await requireUserPage();
  const r = await pingAI();
  const q = new URLSearchParams({
    ai: r.ok ? "ok" : "err",
    ms: String(r.ms),
    msg: r.message.slice(0, 160),
  });
  redirect(`/teacher/settings?${q.toString()}`);
}

export async function changePassword(formData: FormData) {
  const session = await requireUserPage();
  const r = await changeOwnPassword(session.uid, formData);
  if (!r.ok) redirect(`/teacher/settings?pw=${r.code}`);
  redirect("/teacher/settings?pw=ok");
}
