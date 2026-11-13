import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { aiConfig } from "@/lib/ai/client";
import { prisma } from "@/lib/db";
import { SectionTitle } from "@/components/ui";
import { Notice, NoticeIcon } from "@/components/notice";
import { SubmitButton } from "@/components/submit-button";
import { testAIConnection, changePassword } from "./actions";

const PW_MSG: Record<string, { text: string; ok: boolean }> = {
  ok: { text: "密码已更新", ok: true },
  bad: { text: "当前密码不正确", ok: false },
  short: { text: "新密码至少 6 位，且两次输入需一致", ok: false },
};

/**
 * 系统设置（仅管理员）：AI 模型与密钥配置统一收口在这里。
 * 教师端与学生端只保留账号/改密，不再展示任何模型、接口地址或密钥信息。
 */
export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ai?: string; ms?: string; msg?: string; pw?: string }>;
}) {
  const session = await requireAdminPage();
  const { ai, ms, msg, pw } = await searchParams;
  const pwMsg = pw ? PW_MSG[pw] : undefined;

  const cfg = aiConfig();
  const user = await prisma.user.findUnique({
    where: { id: session.uid },
    select: { loginName: true, displayName: true },
  });

  return (
    <AppShell role="ADMIN" userName={session.name} subtitle="系统设置 · AI 与账号" nav={adminNav}>
      <div className="w-full space-y-5">
        <SectionTitle
          title="系统设置"
          desc="AI 模型、密钥与连通性配置仅管理员可见；教师端与学生端不再展示。"
        />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          {/* AI 配置 */}
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <div>
                <h2 className="display text-[15px]">AI 与模型配置</h2>
                <p className="mt-1 text-[11.5px] text-sub">
                  体测建议、AI 出题与成绩报告共用这一套配置；未配置时系统自动降级为内置模板。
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
                  开发环境填写项目根目录 <code className="rounded-[5px] border border-line bg-card px-1.5 py-0.5 text-[11px] text-ink">.env</code>，
                  生产环境填写服务器 <code className="rounded-[5px] border border-line bg-card px-1.5 py-0.5 text-[11px] text-ink">.env.production</code> 并重建容器：
                </p>
                <pre className="mt-2 overflow-x-auto rounded-btn border border-line bg-canvas px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
{`DEEPSEEK_API_KEY="sk-你的密钥"`}
                </pre>
                <p className="mt-2 text-[11px] leading-relaxed text-sub">
                  密钥只从服务器环境变量读取，不会进入数据库、不会发送到浏览器、不会写入日志。
                  没有密钥时所有 AI 入口都会自动降级为内置模板，页面照常可用。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <form action={testAIConnection}>
                  <SubmitButton className="btn btn-primary" pendingText="测试中…">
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

          {/* 管理员账号 */}
          <div className="space-y-5">
            <div className="card overflow-hidden">
              <div className="border-b border-line px-5 py-3.5">
                <h2 className="display text-[15px]">管理员账号</h2>
                <p className="mt-1 text-[11.5px] text-sub">
                  {user?.displayName ?? session.name} · {user?.loginName ?? "—"}
                </p>
              </div>
              <form action={changePassword} className="space-y-4 px-5 py-4">
                {pwMsg && <Notice ok={pwMsg.ok}>{pwMsg.text}</Notice>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="current">当前密码</label>
                    <input id="current" name="current" type="password" className="input" autoComplete="current-password" required />
                  </div>
                  <div>
                    <label className="label" htmlFor="next">新密码</label>
                    <input id="next" name="next" type="password" className="input" minLength={6} autoComplete="new-password" required />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="confirm">确认新密码</label>
                  <input id="confirm" name="confirm" type="password" className="input" minLength={6} autoComplete="new-password" required />
                </div>
                <button type="submit" className="btn btn-primary">
                  保存新密码
                </button>
              </form>
            </div>

            <div className="notice border-line bg-well/60 text-[11.5px] leading-relaxed text-sub">
              权限说明：教师与学生只能修改自己的登录密码；AI 配置、模型线路自检、演示数据与操作审计仅限管理员。
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
