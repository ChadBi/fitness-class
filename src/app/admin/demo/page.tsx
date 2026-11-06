import { SubmitButton } from "@/components/submit-button";
import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { StatStrip, SectionTitle } from "@/components/ui";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { Info } from "@phosphor-icons/react/dist/ssr/Info";
import { Sparkle } from "@phosphor-icons/react/dist/ssr/Sparkle";
import { Trash } from "@phosphor-icons/react/dist/ssr/Trash";
import { demoStats, DEMO_TEACHER_PHONE } from "@/lib/demo";
import { TEACHER_INITIAL_PASSWORD } from "@/lib/auth/password";
import { createDemo, removeDemo } from "./actions";

export default async function DemoPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; c?: string; s?: string; b?: string }>;
}) {
  const session = await requireAdminPage();
  const { ok, c, s, b } = await searchParams;

  const stats = await demoStats();

  return (
    <AppShell role="ADMIN" userName={session.name} subtitle="演示数据" nav={adminNav}>
      <div className="max-w-3xl space-y-4">
        {ok === "created" && (
          <div className="notice-ok">
            <CheckCircle size={16} weight="bold" className="mt-px shrink-0" aria-hidden="true" />
            <div>
              <p className="text-[13px] font-bold">演示数据已生成</p>
              <p className="mt-0.5 text-[12px] font-normal text-body">
                新建 {c} 个班级、{s} 名学生、{b} 个批次。用演示教师账号登录即可查看。
              </p>
            </div>
          </div>
        )}
        {ok === "cleared" && (
          <div className="notice-info">
            <Info size={16} weight="bold" className="mt-px shrink-0" aria-hidden="true" />
            <div>
              <p className="text-[13px] font-bold text-ink">演示数据已清空</p>
              <p className="mt-0.5 text-[12px] font-normal text-body">
                删除了 {c} 个演示班级、{s} 名学生。<b className="text-ink">真实班级与成绩不受影响。</b>
              </p>
            </div>
          </div>
        )}

        <StatStrip
          items={[
            { label: "演示班级", value: stats.classCount, unit: "个" },
            { label: "演示学生", value: stats.studentCount, unit: "人" },
            { label: "演示批次", value: stats.batchCount, unit: "个" },
          ]}
        />

        {/* 生成 */}
        <div className="card relative overflow-hidden">
          <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand/70 via-brand/20 to-transparent" />
          <div className="flex items-start gap-3 border-b border-line px-5 py-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border border-brand-line bg-brand-soft text-brand">
              <Sparkle size={16} weight="bold" aria-hidden="true" />
            </span>
            <div>
              <h2 className="display text-[14.5px] text-ink">生成演示数据</h2>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-sub">
                用来给同事演示、或自己熟悉功能。生成的数据带「演示」标记，可一键清空。
              </p>
            </div>
          </div>

          <form action={createDemo} className="space-y-4 px-5 py-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label" htmlFor="classCount">
                  班级数
                </label>
                <select id="classCount" name="classCount" defaultValue="2" className="input">
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 个
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="studentsPerClass">
                  每班人数
                </label>
                <select id="studentsPerClass" name="studentsPerClass" defaultValue="25" className="input">
                  {[15, 25, 35, 45].map((n) => (
                    <option key={n} value={n}>
                      {n} 人
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="batchCount">
                  批次数量
                </label>
                <select id="batchCount" name="batchCount" defaultValue="2" className="input">
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n} 个
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-btn border border-line bg-well px-3.5 py-2.5">
              <p className="text-[11.5px] leading-relaxed text-sub">
                生成后可用演示教师账号登录查看：
                <b className="tabular ml-1 rounded-[5px] border border-line-strong bg-card px-1.5 py-px font-mono text-[11px] font-semibold text-ink">
                  {DEMO_TEACHER_PHONE}
                </b>
                <span className="mx-1">/</span>
                <b className="tabular rounded-[5px] border border-line-strong bg-card px-1.5 py-px font-mono text-[11px] font-semibold text-ink">
                  {TEACHER_INITIAL_PASSWORD}
                </b>
                <br />
                学生会按性别生成真实分布的成绩，每班第 2 人设为免测，用于验证均分分母剔除。
              </p>
            </div>

            <SubmitButton className="btn-primary" pendingText="生成中…（约 10 秒）">
              生成演示数据
            </SubmitButton>
          </form>
        </div>

        {/* 清空：危险区，红色语义与上面的普通操作区分开 */}
        <div>
          <SectionTitle title="清空演示数据" desc="只删除带「演示」标记的班级" />
          <div className="card relative overflow-hidden border-grade-line-fail">
            <span className="absolute inset-y-0 left-0 w-[3px] bg-grade-fail/70" />
            <div className="flex items-start gap-3 px-5 py-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border border-grade-line-fail bg-grade-soft-fail text-grade-fail">
                <Trash size={16} weight="bold" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[12px] leading-relaxed text-body">
                  删除范围：{stats.classCount} 个演示班级及其学生、批次、成绩、AI 建议。
                  <br />
                  <b className="text-ink">真实班级、真实学生、真实成绩不会被删除。</b>
                </p>
                <form action={removeDemo} className="mt-3">
                  <button
                    type="submit"
                    disabled={stats.classCount === 0}
                    className="btn border border-grade-line-fail bg-grade-soft-fail text-grade-fail enabled:hover:border-grade-fail/70 enabled:hover:bg-grade-fail/15"
                  >
                    <Trash size={14} weight="bold" aria-hidden="true" />
                    清空演示数据
                  </button>
                </form>
                {stats.classCount === 0 && (
                  <p className="mt-2 text-[11px] text-sub">当前没有演示数据</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
