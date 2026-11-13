import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { studentNav } from "@/lib/nav";
import { SectionTitle } from "@/components/ui";
import { Notice } from "@/components/notice";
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
  const msg = sp.pw ? MSG[sp.pw] : undefined;

  const user = await prisma.user.findUnique({
    where: { id: session.uid },
    select: { loginName: true, mustChangePassword: true },
  });

  return (
    <AppShell role="STUDENT" userName={session.name} subtitle="账号设置" nav={studentNav}>
      <div className="w-full space-y-5">
        <SectionTitle
          title="账号设置"
          desc="初始密码是学号后六位，同班同学之间互相知道，建议改成只有你自己知道的内容。"
        />

        {user?.mustChangePassword && (
          <div className="notice border-grade-line-pass bg-grade-soft-pass text-[12px] text-grade-pass">
            你还在使用初始密码。改完之前，系统会一直提示。
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {/* 账号信息 */}
          <div className="card overflow-hidden">
            <div className="border-b border-line px-5 py-3.5">
              <h2 className="display text-[15px]">账号信息</h2>
              <p className="mt-1 text-[11.5px] text-sub">学号即登录账号，由学校统一导入。</p>
            </div>
            <dl className="grid grid-cols-[96px_1fr] text-[12.5px] [&>*:nth-child(n+3)]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-3 [&>dt]:bg-well/60">
              <dt className="text-sub">姓名</dt>
              <dd className="text-ink">{session.name}</dd>
              <dt className="text-sub">登录账号</dt>
              <dd className="num text-ink">{user?.loginName ?? "—"}</dd>
              <dt className="text-sub">角色</dt>
              <dd className="text-ink">学生</dd>
              <dt className="text-sub">密码状态</dt>
              <dd className="text-ink">
                {user?.mustChangePassword ? (
                  <span className="tag border-grade-line-pass bg-grade-soft-pass text-grade-pass">初始密码</span>
                ) : (
                  <span className="tag border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent">已修改</span>
                )}
              </dd>
            </dl>
          </div>

          {/* 修改密码 */}
          <div className="card relative overflow-hidden">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent"
            />
            <div className="border-b border-line px-5 py-3.5">
              <h2 className="display text-[15px]">修改密码</h2>
              <p className="mt-1 text-[11.5px] text-sub">至少 6 位，建议混用字母和数字。</p>
            </div>
            <form action={changeMyPassword} className="space-y-4 px-5 py-4">
              {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor="current">当前密码</label>
                  <input id="current" name="current" type="password" className="input" autoComplete="current-password" required />
                </div>
                <div>
                  <label className="label" htmlFor="next">新密码</label>
                  <input id="next" name="next" type="password" className="input" minLength={6} autoComplete="new-password" required />
                </div>
                <div>
                  <label className="label" htmlFor="confirm">再输一次</label>
                  <input id="confirm" name="confirm" type="password" className="input" minLength={6} autoComplete="new-password" required />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] leading-relaxed text-sub">
                  修改后本次登录仍然有效，下次登录使用新密码。
                </p>
                <SubmitButton className="btn btn-primary shrink-0" pendingText="保存中…">
                  保存新密码
                </SubmitButton>
              </div>
            </form>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
