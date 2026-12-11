import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { StatStrip, SectionTitle } from "@/components/ui";
import { TEACHER_INITIAL_PASSWORD } from "@/lib/auth/password";
import { createTeacher, resetTeacherPassword, toggleTeacherStatus } from "./actions";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { WarningCircle } from "@phosphor-icons/react/dist/ssr/WarningCircle";
import { Key } from "@phosphor-icons/react/dist/ssr/Key";
import { Prohibit } from "@phosphor-icons/react/dist/ssr/Prohibit";
import { Power } from "@phosphor-icons/react/dist/ssr/Power";
import { UserPlus } from "@phosphor-icons/react/dist/ssr/UserPlus";
import { Info } from "@phosphor-icons/react/dist/ssr/Info";
import { ShieldCheck } from "@phosphor-icons/react/dist/ssr/ShieldCheck";

/** 轻斑马纹：只给未悬停的偶数行上底色，避免盖住 .td 的悬停高亮 */
const ZEBRA = "[&>tr:nth-child(even):not(:hover)>td]:bg-well/40";

/** 行内操作按钮：普通 / 危险（红色描边）/ 危险但可逆（默认中性，悬停转红） */
const BTN_BASE =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-[7px] border px-2 py-[3px] text-[11px] font-semibold transition-colors duration-150";
const BTN_ROW = `${BTN_BASE} border-line bg-card text-body hover:border-brand-line hover:bg-brand-soft hover:text-brand`;
const BTN_DANGER = `${BTN_BASE} border-grade-line-fail bg-grade-soft-fail/60 text-grade-fail hover:bg-grade-soft-fail hover:border-grade-fail/60`;
const BTN_DANGER_SOFT = `${BTN_BASE} border-line bg-card text-body hover:border-grade-line-fail hover:bg-grade-soft-fail hover:text-grade-fail`;

const ERRORS: Record<string, string> = {
  phone: "手机号格式不正确（应为 11 位，1 开头）",
  name: "请填写教师姓名",
  dup: "这个手机号已经存在",
  notfound: "找不到该教师账号",
  self: "不能停用当前登录的管理员自己",
};

const OKS: Record<string, string> = {
  created: "教师账号已创建",
  reset: "密码已重置为初始密码",
  status: "账号状态已更新",
};

export default async function AdminTeachers({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; ok?: string }>;
}) {
  const session = await requireAdminPage();
  const { e, ok } = await searchParams;

  const teachers = await prisma.user.findMany({
    where: { role: "TEACHER" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      loginName: true,
      displayName: true,
      status: true,
      mustChangePassword: true,
      createdAt: true,
      teachingClasses: {
        select: { id: true, name: true, _count: { select: { students: true } } },
      },
    },
  });

  const active = teachers.filter((t) => t.status === "ACTIVE").length;
  const totalClasses = teachers.reduce((a, t) => a + t.teachingClasses.length, 0);
  const totalStudents = teachers.reduce(
    (a, t) => a + t.teachingClasses.reduce((b, c) => b + c._count.students, 0),
    0
  );

  return (
    <AppShell role="ADMIN" userName={session.name} subtitle="教师账号与班级归属" nav={adminNav}>
      <StatStrip
        className="mb-6"
        items={[
          { label: "教师总数", value: teachers.length, unit: "人", hint: `启用 ${active} 人` },
          { label: "班级总数", value: totalClasses, unit: "个" },
          { label: "学生总数", value: totalStudents, unit: "人" },
          {
            label: "初始密码未改",
            value: teachers.filter((t) => t.mustChangePassword).length,
            unit: "人",
            tone: "warn",
          },
        ]}
      />

      {e && (
        <div className="notice-err mb-4">
          <WarningCircle size={16} weight="bold" className="mt-px shrink-0" aria-hidden="true" />
          <span>{ERRORS[e] ?? "操作失败"}</span>
        </div>
      )}
      {ok && (
        <div className="notice-ok mb-4">
          <CheckCircle size={16} weight="bold" className="mt-px shrink-0" aria-hidden="true" />
          <span>{OKS[ok] ?? "操作成功"}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* 教师列表 */}
        <div className="lg:col-span-2">
          <SectionTitle title="教师账号" desc="教师只能管理自己名下的班级" />
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px]">
              <thead>
                <tr>
                  <th className="th w-[120px]">手机号（账号）</th>
                  <th className="th w-[80px]">姓名</th>
                  <th className="th">班级</th>
                  <th className="th w-[80px]">状态</th>
                  <th className="th w-[150px]">操作</th>
                </tr>
              </thead>
              <tbody className={ZEBRA}>
                {teachers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="td py-10 text-center text-[12px] text-sub">
                      还没有教师账号，用右侧表单新建一个
                    </td>
                  </tr>
                )}
                {teachers.map((t) => {
                  const isActive = t.status === "ACTIVE";
                  return (
                    <tr key={t.id}>
                      <td className="td tabular text-[12.5px] text-sub">{t.loginName}</td>
                      <td className={`td font-semibold ${isActive ? "text-ink" : "text-sub"}`}>
                        {t.displayName}
                      </td>
                      <td className="td text-[12px] text-body">
                        {t.teachingClasses.length === 0 ? (
                          <span className="text-sub">—</span>
                        ) : (
                          t.teachingClasses.map((c) => c.name).join("、")
                        )}
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap items-center gap-1">
                          {isActive ? (
                            <span className="tag gap-1 border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent">
                              <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                              启用
                            </span>
                          ) : (
                            <span className="tag gap-1 border-line bg-well text-sub">
                              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden="true" />
                              已停用
                            </span>
                          )}
                          {t.mustChangePassword && (
                            <span className="text-[10px] font-semibold text-grade-pass">初始密码</span>
                          )}
                        </div>
                      </td>
                      <td className="td">
                        <div className="flex gap-1.5">
                          <form action={resetTeacherPassword}>
                            <input type="hidden" name="userId" value={t.id} />
                            <button type="submit" className={BTN_DANGER_SOFT}>
                              <Key size={12} weight="bold" aria-hidden="true" />
                              重置密码
                            </button>
                          </form>
                          <form action={toggleTeacherStatus}>
                            <input type="hidden" name="userId" value={t.id} />
                            <button type="submit" className={isActive ? BTN_DANGER : BTN_ROW}>
                              {isActive ? (
                                <Prohibit size={12} weight="bold" aria-hidden="true" />
                              ) : (
                                <Power size={12} weight="bold" aria-hidden="true" />
                              )}
                              {isActive ? "停用" : "启用"}
                            </button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </div>

        {/* 新建 */}
        <div>
          <SectionTitle title="新建教师" desc="账号为手机号" />
          <form action={createTeacher} className="card relative space-y-3 overflow-hidden p-4">
            <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand/70 via-brand/20 to-transparent" />
            <div>
              <label className="label" htmlFor="phone">
                手机号
              </label>
              <input
                id="phone"
                name="phone"
                className="input tabular"
                placeholder="11 位手机号"
                inputMode="numeric"
                maxLength={11}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="name">
                姓名
              </label>
              <input id="name" name="name" className="input" placeholder="教师姓名" required />
            </div>
            <div className="flex items-start gap-2 rounded-btn border border-line bg-well px-3 py-2">
              <Info size={13} weight="bold" className="mt-[3px] shrink-0 text-sub" aria-hidden="true" />
              <p className="text-[11px] leading-relaxed text-sub">
                初始密码为{" "}
                <code className="tabular rounded-[5px] border border-line-strong bg-card px-1.5 py-px font-mono text-[10.5px] text-ink">
                  {TEACHER_INITIAL_PASSWORD}
                </code>
                ，教师首次登录后可在「设置」里修改。
              </p>
            </div>
            <button type="submit" className="btn-primary w-full">
              <UserPlus size={14} weight="bold" aria-hidden="true" />
              创建教师账号
            </button>
          </form>

          <div className="mt-3 rounded-card border border-line bg-well/60 px-4 py-3">
            <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
              <ShieldCheck size={13} weight="bold" className="text-brand" aria-hidden="true" />
              关于权限
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-sub">
              管理员负责账号与系统参数，并可通过<b className="text-ink">教学工作台</b>跨班级维护教学数据。
              普通教师仍只能管理本人班级；所有教学变更都会写入操作审计。
            </p>
            <Link
              href="/admin"
              className="group mt-2 inline-flex items-center text-[11px] font-semibold text-brand transition-colors hover:text-brand-dark"
            >
              返回全局总览{" "}
              <span aria-hidden="true" className="ml-0.5 transition-transform duration-200 group-hover:translate-x-0.5">
                →
              </span>
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
