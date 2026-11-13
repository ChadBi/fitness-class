/** v2 起考试列表与组卷并入工作台首页，保留路由只为兼容旧链接。 */
import { redirect } from "next/navigation";

export default function ExamsIndexRedirect() {
  redirect("/teacher/exam");
}
