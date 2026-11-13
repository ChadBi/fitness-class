import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { prisma } from "@/lib/db";
import { SectionTitle } from "@/components/ui";
import { Notice } from "@/components/notice";
import { changePassword } from "./actions";

const PW_MSG: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "密码已更新", ok: true },
  bad: { text: "当前密码不正确", ok: false },
  short: { text: "新密码至少 6 位，且两次输入需一致", ok: false },
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ pw?: string }>;
}) {
  const session = await requireTeacherPage();
  const { pw } = await searchParams;
  const msg = pw ? PW_MSG[pw] : undefined;

  const user = await prisma.user.findUnique({
    where: { id: session.uid },
    select: { loginName: true, displayName: true, mustChangePassword: true },
  });

  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="账号设置" nav={teacherNav()}>
      <div className="w-full space-y-5">
        <SectionTitle
          title="账号设置"
          desc="管理你的登录密码。AI 模型与密钥由管理员在「系统设置」中统一维护。"
        />

        {user?.mustChangePassword && (
          <div className="notice border-grade-line-pass bg-grade-soft-pass text-[12px] text-grade-pass">
            你还在使用初始密码，建议尽快修改。
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {/* 账号信息 */}
          <div className="card overflow-hidden">
            <div className="border-b border-line px-5 py-3.5">
              <h2 className="display text-[15px]">账号信息</h2>
              <p className="mt-1 text-[11.5px] text-sub">账号由管理员创建，如需变更请联系管理员。</p>
            </div>
            <dl className="grid grid-cols-[96px_1fr] text-[12.5px] [&>*:nth-child(n+3)]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-3 [&>dt]:bg-well/60">
              <dt className="text-sub">姓名</dt>
              <dd className="text-ink">{user?.displayName ?? session.name}</dd>
              <dt className="text-sub">登录账号</dt>
              <dd className="num text-ink">{user?.loginName ?? "—"}</dd>
              <dt className="text-sub">角色</dt>
              <dd className="text-ink">教师</dd>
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
          <div className="card overflow-hidden">
            <div className="border-b border-line px-5 py-3.5">
              <h2 className="display text-[15px]">修改密码</h2>
              <p className="mt-1 text-[11.5px] text-sub">
                当前账号 {user?.loginName} · 新密码至少 6 位
              </p>
            </div>
            <form action={changePassword} className="space-y-4 px-5 py-4">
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
                  <label className="label" htmlFor="confirm">确认新密码</label>
                  <input id="confirm" name="confirm" type="password" className="input" minLength={6} autoComplete="new-password" required />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] leading-relaxed text-sub">
                  建议混用字母和数字，不要与其他系统共用。
                </p>
                <button type="submit" className="btn btn-primary shrink-0">
                  保存新密码
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
