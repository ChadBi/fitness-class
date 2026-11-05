import { redirect } from "next/navigation";
import { readSession, homeFor } from "@/lib/auth/session";

/** 根路径按角色分流；未登录去登录页 */
export default async function RootPage() {
  const session = await readSession();
  if (!session) redirect("/login");
  redirect(homeFor(session.role));
}
