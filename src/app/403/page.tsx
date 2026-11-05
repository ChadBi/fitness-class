import Link from "next/link";
import { readSession, homeFor } from "@/lib/auth/session";

export default async function Forbidden() {
  const session = await readSession();
  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <div className="w-full max-w-[400px] text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-grade-soft-fail text-[22px]">
          🔒
        </div>
        <h1 className="text-[19px] font-bold text-ink">无权访问</h1>
        <p className="mx-auto mt-2 max-w-[320px] text-[12.5px] leading-relaxed text-sub">
          你的账号角色没有访问这个页面的权限。如果你是学生，只能查看自己的成绩；教师只能管理自己带的班级。
        </p>
        <Link
          href={session ? homeFor(session.role) : "/login"}
          className="btn-primary mt-6 inline-flex"
        >
          返回我的首页
        </Link>
      </div>
    </main>
  );
}
