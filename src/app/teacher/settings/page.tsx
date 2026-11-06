import { SubmitButton } from "@/components/submit-button";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { aiConfig } from "@/lib/ai/client";
import { prisma } from "@/lib/db";
import { testAIConnection, changePassword } from "./actions";
import { Notice, NoticeIcon } from "../_components/notice";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ai?: string; ms?: string; msg?: string; pw?: string }>;
}) {
  const session = await requireTeacherPage();
  const { ai, ms, msg, pw } = await searchParams;

  const cfg = aiConfig();
  const user = await prisma.user.findUnique({
    where: { id: session.uid },
    select: { loginName: true, displayName: true, mustChangePassword: true },
  });

  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="账号与 AI 配置" nav={teacherNav()}>
      <div className="max-w-2xl space-y-4">
        {/* AI 配置 */}
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div>
              <h2 className="display text-[15px]">AI 训练建议</h2>
              <p className="mt-1 text-[11.5px] text-sub">
                未配置时系统自动使用内置模板，功能不受影响
              </p>
            </div>
            <span
              className={`tag gap-1.5 ${
                cfg.enabled
                  ? "border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent"
                  : "border-line bg-well text-sub"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${cfg.enabled ? "bg-grade-excellent" : "bg-sub/60"}`}
              />
              {cfg.enabled ? "已配置" : "未配置"}
            </span>
          </div>

          <div className="space-y-3 px-5 py-4">
            <dl className="grid grid-cols-[100px_1fr] overflow-hidden rounded-btn border border-line text-[12.5px] [&>*:nth-child(n+3)]:border-t [&>*]:border-line [&>*]:px-3 [&>*]:py-2 [&>dt]:bg-well/60">
              <dt className="text-sub">服务商</dt>
              <dd className="text-ink">OpenAI 兼容接口</dd>
              <dt className="text-sub">模型</dt>
              <dd className="tabular text-ink">{cfg.model}</dd>
              <dt className="text-sub">接口地址</dt>
              <dd className="tabular break-all text-ink">{cfg.baseUrl}</dd>
              <dt className="text-sub">思考模式</dt>
              <dd className="text-ink">
                {cfg.reasoning === "off" ? (
                  <>
                    <span className="tag border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent">
                      已关闭
                    </span>
                    <span className="ml-2 text-[11.5px] text-sub">生成更快、更省 token</span>
                  </>
                ) : (
                  <span className="tabular">{cfg.reasoning}</span>
                )}
              </dd>
              <dt className="text-sub">密钥</dt>
              <dd className="tabular text-ink">
                {cfg.enabled ? cfg.keyHint : <span className="text-sub">未填写</span>}
              </dd>
            </dl>

            <div className="rounded-btn border border-line bg-well/70 px-3.5 py-3">
              <p className="text-[12px] font-semibold text-ink">密钥写在这里</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
                打开项目根目录的 <code className="rounded-[5px] border border-line bg-card px-1.5 py-0.5 text-[11px] text-ink">.env</code>{" "}
                文件，填写这一行后重启开发服务器：
              </p>
              <pre className="mt-2 overflow-x-auto rounded-btn border border-line bg-canvas px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
{`DEEPSEEK_API_KEY="sk-你的密钥"`}
              </pre>
              <p className="mt-2 text-[11px] leading-relaxed text-sub">
                密钥只从服务器环境变量读取，不会进入数据库、不会发送到浏览器、不会写入日志。
                没有密钥时所有 AI 入口都会自动降级为内置模板，页面照常可用。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form action={testAIConnection}>
                <SubmitButton className="btn-primary py-1.5 text-[12px]" pendingText="测试中…">
                  测试连接
                </SubmitButton>
              </form>
              {ai === "ok" && (
                <span role="status" className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-grade-excellent">
                  <NoticeIcon ok />
                  连接正常（{ms} ms）
                </span>
              )}
              {ai === "err" && (
                <span role="alert" className="inline-flex items-start gap-1.5 text-[11.5px] font-semibold text-grade-fail">
                  <NoticeIcon ok={false} />
                  连接失败：{msg}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 修改密码 */}
        <div className="card overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="display text-[15px]">修改密码</h2>
            <p className="mt-1 text-[11.5px] text-sub">
              当前账号 {user?.loginName}
              {user?.mustChangePassword && " · 仍在使用初始密码，建议修改"}
            </p>
          </div>
          <form action={changePassword} className="space-y-3 px-5 py-4">
            {pw === "ok" && (
              <Notice ok>密码已更新</Notice>
            )}
            {pw === "bad" && (
              <Notice ok={false}>当前密码不正确</Notice>
            )}
            {pw === "short" && (
              <Notice ok={false}>新密码至少 6 位，且两次输入需一致</Notice>
            )}
            <div>
              <label className="label" htmlFor="current">
                当前密码
              </label>
              <input id="current" name="current" type="password" className="input" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="next">
                  新密码
                </label>
                <input id="next" name="next" type="password" className="input" minLength={6} required />
              </div>
              <div>
                <label className="label" htmlFor="confirm">
                  确认新密码
                </label>
                <input id="confirm" name="confirm" type="password" className="input" minLength={6} required />
              </div>
            </div>
            <button type="submit" className="btn-ghost">
              保存新密码
            </button>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
