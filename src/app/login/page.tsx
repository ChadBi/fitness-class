import { redirect } from "next/navigation";
import { readSession, homeFor } from "@/lib/auth/session";
import { LoginForm } from "@/components/login-form";
import { LoginExperience } from "@/components/login-experience";
import "./login.css";

const ERRORS: Record<string, string> = {
  empty: "请输入账号和密码",
  bad: "账号或密码错误",
  locked: "尝试次数过多，请稍后再试",
  disabled: "该账号已被停用，请联系管理员",
};

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ e?: string; s?: string }>;
}) {
  const session = await readSession();
  if (session) redirect(homeFor(session.role));
  const { e, s } = await searchParams;
  const seconds = Number(s);
  const lockedSecs = e === "locked" && Number.isFinite(seconds) ? Math.max(0, seconds) : 0;

  return (
    <LoginExperience>
      <LoginForm msg={e ? ERRORS[e] ?? "登录失败" : null} lockedSecs={lockedSecs} />
    </LoginExperience>
  );
}
