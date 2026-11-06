import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { studentNav } from "@/lib/nav";
import { SectionTitle } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { changeMyPassword } from "./actions";

const MSG: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "密码已修改，下次登录请使用新密码。", ok: true },
  short: { text: "新密码至少 6 位。", ok: false },
  mismatch: { text: "两次输入的新密码不一致。", ok: false },
  bad: { text: "当前密码不正确。", ok: false },
};

export default async function StudentSettings({
  searchParams,
}: {
  searchParams: Promise<{ pw?: string }>;
}) {
  const session = await requireStudentPage();
  const sp = await searchParams;
  const msg = sp.pw ? MSG[sp.pw] : null;

  const user = await prisma.user.findUnique({
    where: { id: session.uid },
    select: { loginName: true, mustChangePassword: true },
  });

  return (
    <AppShell role="STUDENT" userName={session.name} nav={studentNav}>
      <SectionTitle
        title="账号设置"
        desc="初始密码是学号后六位，同班同学之间互相知道，建议改成只有你自己知道的内容。"
      />

      {user?.mustChangePassword && (
        <div className="notice mb-4 max-w-[440px] border-grade-line-pass bg-grade-soft-pass text-[12px] text-grade-pass">
          你还在使用初始密码。改完之前，系统会一直提示。
        </div>
      )}

      <div className="card relative max-w-[440px] overflow-hidden p-5 sm:p-6">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent"
        />
        <form action={changeMyPassword}>
          {msg && (
            <div className={`mb-4 font-semibold ${msg.ok ? "notice-ok" : "notice-err"}`}>
              {msg.text}
            </div>
          )}

          <div className="mb-4 border-b border-line pb-4">
            <label className="label" htmlFor="loginName">账号</label>
            <input
              id="loginName"
              value={user?.loginName ?? ""}
              readOnly
              className="input num cursor-not-allowed text-[15px] opacity-70"
            />
          </div>

          <div className="mb-3">
            <label className="label" htmlFor="current">当前密码</label>
            <input
              id="current"
              name="current"
              type="password"
              className="input"
              autoComplete="current-password"
              required
            />
          </div>

          <div className="mb-3">
            <label className="label" htmlFor="next">新密码</label>
            <input
              id="next"
              name="next"
              type="password"
              className="input"
              minLength={6}
              autoComplete="new-password"
              required
            />
            <p className="mt-1 text-[10.5px] text-sub">至少 6 位，建议混用字母和数字。</p>
          </div>

          <div className="mb-5">
            <label className="label" htmlFor="confirm">再输一次</label>
            <input
              id="confirm"
              name="confirm"
              type="password"
              className="input"
              minLength={6}
              autoComplete="new-password"
              required
            />
          </div>

          <SubmitButton className="btn-primary w-full py-2.5" pendingText="保存中…">
            保存新密码
          </SubmitButton>
        </form>
      </div>
    </AppShell>
  );
}
