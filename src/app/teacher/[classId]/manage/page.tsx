import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav, teacherNav } from "@/lib/nav";
import { SectionTitle, Empty, GradeBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Notice } from "../../_components/notice";
import { GRADE_LABEL } from "@/lib/standard";
import { renameBatch, deleteBatch, createBatch, addStudent, updateStudent, deleteStudent, transferStudent } from "./actions";

/** 批次 + 学生管理（P0-2 / P0-4） */

const MSG: Record<string, string> = {
  batchName: "批次名称不能为空",
  batchDate: "测试日期无效",
  batchDup: "同学年下已有同名批次",
  batchNotEmpty: "该批次已有成绩，不能删除",
  studentNo: "学号不能为空",
  studentName: "姓名不能为空",
  gender: "请选择性别",
  grade: "请选择年级",
  studentDup: "该学号已存在",
  studentHasResults: "该生已有成绩，不能删除",
  studentHasRecords: "该生已有考试或训练记录，不能删除或转班",
  notfound: "记录不存在",
  toolong: "内容过长，请精简后再试",
  batchRenamed: "批次已改名",
  batchDeleted: "批次已删除",
  batchCreated: "批次已创建",
  studentAdded: "已添加学生",
  studentUpdated: "已保存",
  studentDeleted: "已删除学生",
  studentTransferred: "已转班",
  transferTarget: "请选择目标班级",
};

export default async function ManagePage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ ok?: string; e?: string; n?: string; no?: string }>;
}) {
  const { classId } = await params;
  const sp = await searchParams;
  const session = await requireTeacherPage();

  const cls = await prisma.classGroup.findFirst({
    where: {
      id: classId,
      ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
    },
    select: {
      name: true,
      schoolYear: true,
      batches: {
        orderBy: { testDate: "desc" },
        select: { id: true, name: true, testDate: true, _count: { select: { results: true } } },
      },
      students: {
        orderBy: { studentNo: "asc" },
        select: {
          id: true, studentNo: true, name: true, gender: true, grade: true,
          _count: { select: { results: true, examAttempts: true, aerobicSessions: true } },
        },
      },
    },
  });
  if (!cls) notFound();

  // 转班目标：TEACHER 限本人其它班级；ADMIN 可跨教师选择全校其它班级
  const otherClasses = await prisma.classGroup.findMany({
    where: {
      NOT: { id: classId },
      ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const key = sp.ok ?? sp.e;
  const msg = key ? MSG[key] : null;
  const isErr = !!sp.e;

  return (
    <AppShell
      role={session.role}
      userName={session.name}
      subtitle={`${cls.name} · ${cls.schoolYear} 学年`}
      nav={session.role === "ADMIN" ? adminNav : teacherNav(classId)}
    >
      {msg && (
        <Notice ok={!isErr} className="mb-4">
          {msg}
          {sp.n && <span className="tabular"> （{sp.n} 条）</span>}
        </Notice>
      )}

      {/* 批次 */}
      <SectionTitle
        title="测试批次"
        desc="改名不影响已录成绩。已有成绩的批次不能删除。"
      />

      <details className="card mb-3 px-4 py-3">
        <summary className="cursor-pointer select-none text-[13px] font-semibold text-ink transition-colors marker:text-brand hover:text-brand">新建批次</summary>
        <form action={createBatch} className="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="classId" value={classId} />
          <div className="min-w-[180px] flex-1">
            <label className="label" htmlFor="bname">批次名称</label>
            <input id="bname" name="name" className="input" maxLength={40} placeholder="如：2026 秋季体测" required />
          </div>
          <div className="w-[160px]">
            <label className="label" htmlFor="bdate">测试日期</label>
            <input id="bdate" name="testDate" type="date" className="input" required />
          </div>
          <SubmitButton className="btn-primary py-2 text-[12.5px]" pendingText="创建中…">创建</SubmitButton>
        </form>
      </details>

      {cls.batches.length === 0 ? (
        <Empty title="还没有批次" desc="先创建一个测试批次，再去录入成绩。" />
      ) : (
        <div className="card mb-6 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">批次名称</th>
                <th className="th w-[110px]">测试日期</th>
                <th className="th w-[90px] text-right">成绩条数</th>
                <th className="th w-[180px] text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {cls.batches.map((b) => (
                <tr key={b.id} className="even:bg-well/40">
                  <td className="td">
                    <form action={renameBatch} className="flex items-center gap-2">
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="id" value={b.id} />
                      <input
                        name="name"
                        maxLength={40}
                        defaultValue={b.name}
                        className="w-full rounded-btn border border-transparent bg-transparent transition-colors px-1.5 py-1 text-[13px] text-ink hover:border-line focus:border-brand focus:bg-well focus:outline-none"
                      />
                      <button type="submit" className="shrink-0 rounded-btn px-1.5 py-0.5 text-[11px] font-semibold text-brand transition-colors hover:bg-brand-soft">
                        保存
                      </button>
                    </form>
                  </td>
                  <td className="td tabular text-sub">{b.testDate.toISOString().slice(0, 10)}</td>
                  <td className="td tabular text-right text-sub">{b._count.results}</td>
                  <td className="td text-right">
                    {b._count.results === 0 ? (
                      <form action={deleteBatch}>
                        <input type="hidden" name="classId" value={classId} />
                        <input type="hidden" name="id" value={b.id} />
                        <button type="submit" className="text-[11.5px] font-semibold text-sub hover:text-grade-fail">
                          删除
                        </button>
                      </form>
                    ) : (
                      <span className="tag border-line bg-well text-sub">有成绩，锁定</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 学生 */}
      <SectionTitle
        title="学生名单"
        desc="改姓名/性别/年级会立即影响算分（项目与权重随性别变）。有成绩的学生不能删除。"
      />

      <details className="card mb-3 px-4 py-3">
        <summary className="cursor-pointer select-none text-[13px] font-semibold text-ink transition-colors marker:text-brand hover:text-brand">添加学生</summary>
        <form action={addStudent} className="mt-3 flex flex-wrap items-end gap-3">
          <input type="hidden" name="classId" value={classId} />
          <div className="w-[140px]">
            <label className="label" htmlFor="sno">学号</label>
            <input id="sno" name="studentNo" className="input" maxLength={24} required />
          </div>
          <div className="w-[120px]">
            <label className="label" htmlFor="sname">姓名</label>
            <input id="sname" name="name" className="input" maxLength={20} required />
          </div>
          <div className="w-[80px]">
            <label className="label" htmlFor="sgender">性别</label>
            <select id="sgender" name="gender" className="input" required>
              <option value="M">男</option>
              <option value="F">女</option>
            </select>
          </div>
          <div className="w-[90px]">
            <label className="label" htmlFor="sgrade">年级</label>
            <select id="sgrade" name="grade" className="input" required>
              {(Object.keys(GRADE_LABEL) as Array<keyof typeof GRADE_LABEL>).map((g) => (
                <option key={g} value={g}>
                  {GRADE_LABEL[g]}
                </option>
              ))}
            </select>
          </div>
          <SubmitButton className="btn-primary py-2 text-[12.5px]" pendingText="添加中…">添加</SubmitButton>
        </form>
      </details>

      {cls.students.length === 0 ? (
        <Empty title="还没有学生" desc="可以在这里逐个添加，也可以在「历史导入」页批量导入。" />
      ) : (
        <div className="card overflow-hidden">
          <div className="max-h-[560px] overflow-y-auto">
            <table className="w-full">
              <thead className="sticky top-0">
                <tr>
                  <th className="th w-[110px]">学号</th>
                  <th className="th">姓名</th>
                  <th className="th w-[80px]">性别</th>
                  <th className="th w-[90px]">年级</th>
                  <th className="th w-[80px] text-right">成绩</th>
                  <th className="th w-[150px] text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {cls.students.map((s) => (
                  <tr key={s.id} className="even:bg-well/40">
                    <td className="td tabular text-sub">{s.studentNo}</td>
                    <td className="td">
                      <form action={updateStudent} className="flex items-center gap-2">
                        <input type="hidden" name="classId" value={classId} />
                        <input type="hidden" name="id" value={s.id} />
                        <input
                          name="name"
                          maxLength={20}
                          defaultValue={s.name}
                          className="w-full rounded-btn border border-transparent bg-transparent transition-colors px-1.5 py-1 text-[13px] text-ink hover:border-line focus:border-brand focus:bg-well focus:outline-none"
                        />
                        <select
                          name="gender"
                          defaultValue={s.gender}
                          className="rounded-btn border border-transparent bg-transparent transition-colors px-1 py-1 text-[12px] text-body hover:border-line focus:border-brand focus:outline-none"
                        >
                          <option value="M">男</option>
                          <option value="F">女</option>
                        </select>
                        <select
                          name="grade"
                          defaultValue={s.grade}
                          className="rounded-btn border border-transparent bg-transparent transition-colors px-1 py-1 text-[12px] text-body hover:border-line focus:border-brand focus:outline-none"
                        >
                          {(Object.keys(GRADE_LABEL) as Array<keyof typeof GRADE_LABEL>).map((g) => (
                            <option key={g} value={g}>
                              {GRADE_LABEL[g]}
                            </option>
                          ))}
                        </select>
                        <button type="submit" className="shrink-0 rounded-btn px-1.5 py-0.5 text-[11px] font-semibold text-brand transition-colors hover:bg-brand-soft">
                          保存
                        </button>
                      </form>
                    </td>
                    <td className="td text-center text-sub">{s.gender === "M" ? "男" : "女"}</td>
                    <td className="td text-center text-sub">
                      {GRADE_LABEL[s.grade]}
                    </td>
                    <td className="td tabular text-right text-sub">{s._count.results}</td>
                    <td className="td">
                      {(() => {
                        const canTransfer = s._count.results === 0 && s._count.examAttempts === 0;
                        const canDelete = canTransfer && s._count.aerobicSessions === 0;
                        if (!canTransfer && !canDelete) {
                          return (
                            <div className="text-right">
                              <span className="tag border-line bg-well text-sub">
                                {s._count.results > 0 ? "有成绩" : "有记录"}
                              </span>
                            </div>
                          );
                        }
                        return (
                          <div className="flex items-center justify-end gap-2">
                            {canTransfer && otherClasses.length > 0 && (
                              <form action={transferStudent} className="flex items-center gap-1">
                                <input type="hidden" name="classId" value={classId} />
                                <input type="hidden" name="id" value={s.id} />
                                <select
                                  name="toClassId"
                                  defaultValue=""
                                  className="max-w-[110px] rounded-btn border border-line bg-well px-1.5 py-1 text-[11px] text-body transition-colors hover:border-line-strong focus:border-brand focus:outline-none"
                                >
                                  <option value="">转班到…</option>
                                  {otherClasses.map((o) => (
                                    <option key={o.id} value={o.id}>{o.name}</option>
                                  ))}
                                </select>
                                <button type="submit" className="rounded-btn px-1.5 py-0.5 text-[11px] font-semibold text-brand transition-colors hover:bg-brand-soft">
                                  转
                                </button>
                              </form>
                            )}
                            {canDelete ? (
                              <form action={deleteStudent}>
                                <input type="hidden" name="classId" value={classId} />
                                <input type="hidden" name="id" value={s.id} />
                                <button type="submit" className="text-[11.5px] font-semibold text-sub hover:text-grade-fail">
                                  删除
                                </button>
                              </form>
                            ) : (
                              <span className="tag border-line bg-well text-sub">有记录</span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
