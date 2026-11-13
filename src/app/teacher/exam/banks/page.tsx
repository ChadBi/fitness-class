/** v2 起题库列表并入工作台首页，保留路由只为兼容旧链接。 */
import { redirect } from "next/navigation";

export default function BanksIndexRedirect() {
  redirect("/teacher/exam");
}
