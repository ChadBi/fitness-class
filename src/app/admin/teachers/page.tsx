import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { StatCard, SectionTitle } from "@/components/ui";
import { TEACHER_INITIAL_PASSWORD } from "@/lib/auth/password";
import { createTeacher, resetTeacherPassword, toggleTeacherStatus } from "./actions";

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
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="教师总数" value={teachers.length} unit="人" hint={`启用 ${active} 人`} />
        <StatCard label="班级总数" value={totalClasses} unit="个" />
        <StatCard label="学生总数" value={totalStudents} unit="人" />
        <StatCard
          label="初始密码未改"
          value={teachers.filter((t) => t.mustChangePassword).length}
          unit="人"
          tone="warn"
        />
      </div>

      {e && (
        <div className="mb-4 rounded-btn border border-grade-line-fail bg-grade-soft-fail px-4 py-2.5 text-[12.5px] text-grade-fail">
          {ERRORS[e] ?? "操作失败"}
        </div>
      )}
      {ok && (
        <div className="mb-4 rounded-btn border border-grade-line-excellent bg-grade-soft-excellent px-4 py-2.5 text-[12.5px] text-grade-excellent">
          {OKS[ok] ?? "操作成功"}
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
              <tbody>
                {teachers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="td py-8 text-center text-[12px] text-sub">
                      还没有教师账号，用右侧表单新建一个
                    </td>
                  </tr>
                )}
                {teachers.map((t) => (
                  <tr key={t.id}>
                    <td className="td tabular text-sub">{t.loginName}</td>
                    <td className="td font-medium text-ink">{t.displayName}</td>
                    <td className="td text-[12px] text-body">
                      {t.teachingClasses.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        t.teachingClasses.map((c) => c.name).join("、")
                      )}
                    </td>
                    <td className="td">
                      {t.status === "ACTIVE" ? (
                        <span className="tag border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent">
                          启用
                        </span>
                      ) : (
                        <span className="tag border-line bg-canvas text-sub">已停用</span>
                      )}
                      {t.mustChangePassword && (
                        <span className="ml-1 text-[10px] text-sub">初始密码</span>
                      )}
                    </td>
                    <td className="td">
                      <div className="flex gap-1.5">
                        <form action={resetTeacherPassword}>
                          <input type="hidden" name="userId" value={t.id} />
                          <button
                            type="submit"
                            className="rounded border border-line px-2 py-0.5 text-[11px] font-semibold text-body hover:bg-canvas"
                          >
                            重置密码
                          </button>
                        </form>
                        <form action={toggleTeacherStatus}>
                          <input type="hidden" name="userId" value={t.id} />
                          <button
                            type="submit"
                            className="rounded border border-line px-2 py-0.5 text-[11px] font-semibold text-body hover:bg-canvas"
                          >
                            {t.status === "ACTIVE" ? "停用" : "启用"}
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </div>
        </div>

        {/* 新建 */}
        <div>
          <SectionTitle title="新建教师" desc="账号为手机号" />
          <form action={createTeacher} className="card space-y-3 p-4">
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
            <div className="rounded-btn border border-line bg-canvas px-3 py-2">
              <p className="text-[11px] leading-relaxed text-sub">
                初始密码为 <code className="rounded bg-card px-1 text-[10.5px]">{TEACHER_INITIAL_PASSWORD}</code>
                ，教师首次登录后可在「设置」里修改。
              </p>
            </div>
            <button type="submit" className="btn-primary w-full">
              创建教师账号
            </button>
          </form>

          <div className="mt-3 rounded-card border border-line bg-canvas px-4 py-3">
            <p className="text-[11.5px] font-semibold text-ink">关于权限</p>
            <p className="mt-1 text-[11px] leading-relaxed text-sub">
              管理员只负责账号与系统参数，<b className="text-ink">不参与教学数据录入</b>。
              这样出现分数争议时可以明确界定修改来源。
            </p>
            <Link href="/admin" className="mt-2 inline-block text-[11px] font-semibold text-brand">
              返回全局总览 →
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
