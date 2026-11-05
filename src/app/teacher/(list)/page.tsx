import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { StatStrip, GradeBadge, SectionTitle, Empty } from "@/components/ui";
import { GRADE_LABEL } from "@/lib/standard";
import { radarFromResults } from "@/lib/insight";
import { createClass, deleteClass, renameClass } from "./actions";
import { NewClassDialog } from "@/components/new-class-dialog";
import type { Grade } from "@prisma/client";


export default async function TeacherHome({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; e?: string; n?: string; b?: string }>;
}) {
  const sp = await searchParams;
  const session = await requireTeacherPage();

  // 一次拿班级 + 学生数 + 最新批次
  const classes = await prisma.classGroup.findMany({
    where: { teacherId: session.uid, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      schoolYear: true,
      _count: { select: { students: true } },
      batches: {
        where: { status: "ACTIVE" },
        orderBy: { testDate: "desc" },
        take: 1,
        select: { id: true, name: true, testDate: true },
      },
    },
  });

  const classIds = classes.map((c) => c.id);
  const batchIds = classes.map((c) => c.batches[0]?.id).filter((x): x is string => !!x);

  /**
   * 统计与年级各用一次聚合查询搞定。
   * 原来是「每个班查两次」，班一多就是 N+1，3 个班要 7 次往返。
   */
  const [allResults, gradeGroups] = await Promise.all([
    batchIds.length
      ? prisma.batchResult.findMany({
          where: { batchId: { in: batchIds } },
          select: { batchId: true, grade: true, totalScore: true, itemScores: true },
        })
      : Promise.resolve([] as Array<{ batchId: string; grade: string | null; totalScore: number | null; itemScores: unknown }>),
    classIds.length
      ? prisma.student.groupBy({
          by: ["classId", "grade"],
          where: { classId: { in: classIds } },
          _count: { _all: true },
        })
      : Promise.resolve([] as Array<{ classId: string; grade: Grade; _count: { _all: number } }>),
  ]);

  // 按批次归并统计
  const statsByBatch = new Map<
    string,
    { tested: number; pass: number; excellent: number; sum: number; results: typeof allResults }
  >();
  for (const r of allResults) {
    if (!r.grade || r.grade === "免测" || r.totalScore == null) continue;
    const s = statsByBatch.get(r.batchId) ?? {
      tested: 0,
      pass: 0,
      excellent: 0,
      sum: 0,
      results: [] as typeof allResults,
    };
    s.tested++;
    s.sum += r.totalScore;
    if (r.grade !== "不及格") s.pass++;
    if (r.grade === "优秀") s.excellent++;
    s.results.push(r);
    statsByBatch.set(r.batchId, s);
  }

  // 每班年级取人数最多的那一组（同班同年级）
  const gradeByClass = new Map<string, { grade: Grade; n: number }>();
  for (const g of gradeGroups) {
    const prev = gradeByClass.get(g.classId);
    if (!prev || g._count._all > prev.n) {
      gradeByClass.set(g.classId, { grade: g.grade, n: g._count._all });
    }
  }

  const cards = classes.map((c) => {
    const batch = c.batches[0] ?? null;
    const st = batch ? statsByBatch.get(batch.id) : undefined;
    const tested = st?.tested ?? 0;
    const avg = tested > 0 ? (st?.sum ?? 0) / tested : null;
    const passRate = tested > 0 ? (st?.pass ?? 0) / tested : null;
    const excellentRate = tested > 0 ? (st?.excellent ?? 0) / tested : null;

    // 七维画像：用来找这个班的最强项和最弱项（与雷达图口径一致）
    const dims = st ? radarFromResults(st.results).filter((d) => d.value != null) : [];
    const sorted = [...dims].sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
    const weakest = sorted[0] ?? null;
    const strongest = sorted[sorted.length - 1] ?? null;
    const grade =
      passRate == null
        ? null
        : passRate >= 0.9
        ? "优秀"
        : passRate >= 0.8
        ? "良好"
        : passRate >= 0.6
        ? "及格"
        : "不及格";

    const g = gradeByClass.get(c.id)?.grade;

    return {
      id: c.id,
      name: c.name,
      schoolYear: c.schoolYear,
      gradeLabel: g ? GRADE_LABEL[g] : "—",
      studentCount: c._count.students,
      batchName: batch?.name ?? null,
      testDate: batch?.testDate ?? null,
      tested,
      avg,
      passRate,
      excellentRate,
      weakest,
      strongest,
      grade,
    };
  });

  const totalStudents = cards.reduce((a, c) => a + c.studentCount, 0);
  const totalTested = cards.reduce((a, c) => a + c.tested, 0);
  const overallAvg = (() => {
    const valid = cards.filter((c) => c.avg != null);
    if (!valid.length) return null;
    const weighted = valid.reduce((a, c) => a + (c.avg as number) * c.tested, 0);
    const n = valid.reduce((a, c) => a + c.tested, 0);
    return n ? weighted / n : null;
  })();

  /** 创建类错误交给弹窗展示，其余（删除/改名）走页面顶部提示条 */
  const CREATE_ERRORS: Record<string, string> = {
    dup: "同一学年下已有同名班级，换个名字或学年试试。",
    year: "学年格式应为 2026-2027。",
    toolong: "名称过长（上限 40 字）。",
    name: "班级名称不能为空。",
  };
  const createError = sp.e ? CREATE_ERRORS[sp.e] ?? null : null;

  const notice = createError
    ? null
    : sp.e === "notempty"
    ? { text: `该班还有 ${sp.n} 名学生、${sp.b} 个批次，不能删除。`, ok: false }
    : sp.ok === "created"
    ? { text: "班级已创建。", ok: true }
    : sp.ok === "deleted"
    ? { text: "班级已删除。", ok: true }
    : sp.ok === "renamed"
    ? { text: "班级已改名。", ok: true }
    : null;

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle={`共 ${cards.length} 个班级`}
      nav={teacherNav()}
      actions={<NewClassDialog action={createClass} error={createError} />}
    >
      <StatStrip
        className="mb-6"
        items={[
          { label: "我的班级", value: cards.length, unit: "个" },
          { label: "学生总数", value: totalStudents, unit: "人" },
          { label: "已测人次", value: totalTested, unit: "人", hint: "最新批次" },
          {
            label: "总体均分",
            value: overallAvg != null ? overallAvg.toFixed(1) : "—",
            unit: overallAvg != null ? "分" : undefined,
            tone: "good" as const,
          },
        ]}
      />

      {/* 操作结果提示 */}
      {notice && (
        <div
          className={`mb-4 rounded-btn border px-3 py-2 text-[12.5px] font-semibold ${
            notice.ok
              ? "border-grade-line-excellent bg-grade-soft-excellent text-grade-excellent"
              : "border-grade-line-fail bg-grade-soft-fail text-grade-fail"
          }`}
        >
          {notice.text}
        </div>
      )}


      {/* 多班对比：只在带 2 个班以上时出现 */}
      {cards.length > 1 && (
        <div className="card mb-4 px-4 py-3.5">
          <div className="mb-2.5 flex items-baseline justify-between">
            <h2 className="text-[13px] font-bold text-ink">多班对比</h2>
            <span className="text-[10.5px] text-sub">按均分排序，最长条为最高分</span>
          </div>
          <div className="space-y-2">
            {[...cards]
              .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0))
              .map((c) => {
                const max = Math.max(...cards.map((x) => x.avg ?? 0), 1);
                const w = c.avg != null ? Math.max(2, (c.avg / max) * 100) : 0;
                const isTop = c.avg != null && c.avg === max;
                return (
                  <div key={c.id} className="flex items-center gap-2.5">
                    <span className="w-[150px] shrink-0 truncate text-[11.5px] text-body">
                      {c.name}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-well">
                      <div
                        className={`h-full rounded-full ${isTop ? "bg-brand" : "bg-brand/45"}`}
                        style={{ width: `${w}%` }}
                      />
                    </div>
                    <span className="num w-[52px] shrink-0 text-right text-[13px] text-ink">
                      {c.avg != null ? c.avg.toFixed(1) : "—"}
                    </span>
                    <span className="tabular w-[58px] shrink-0 text-right text-[10.5px] text-sub">
                      {c.passRate != null ? `达标 ${(c.passRate * 100).toFixed(0)}%` : ""}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* 班级对比表：不点进班级也能横向比 */}
      {cards.length > 1 && (
        <div className="card mb-4 overflow-hidden">
          <div className="flex items-baseline justify-between px-4 pb-2 pt-3.5">
            <h2 className="text-[13px] font-bold text-ink">班级对比</h2>
            <span className="text-[10.5px] text-sub">取各班最新批次，点击班级名可进入</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th">班级</th>
                  <th className="th w-[64px] text-center">年级</th>
                  <th className="th w-[80px] text-right">已测/总数</th>
                  <th className="th w-[72px] text-right">均分</th>
                  <th className="th w-[72px] text-right">达标率</th>
                  <th className="th w-[72px] text-right">优秀率</th>
                  <th className="th w-[120px]">最弱项</th>
                  <th className="th w-[120px]">最强项</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id} className="hover:bg-well/40">
                    <td className="td">
                      <Link href={`/teacher/${c.id}`} className="font-semibold text-ink hover:text-brand">
                        {c.name}
                      </Link>
                    </td>
                    <td className="td text-center text-sub">{c.gradeLabel}</td>
                    <td className="td tabular text-right text-body">
                      {c.tested}
                      <span className="text-sub">/{c.studentCount}</span>
                    </td>
                    <td className="td tabular text-right font-bold text-ink">
                      {c.avg != null ? c.avg.toFixed(1) : "—"}
                    </td>
                    <td
                      className={`td tabular text-right ${
                        c.passRate != null && c.passRate < 0.9 ? "text-grade-pass" : "text-body"
                      }`}
                    >
                      {c.passRate != null ? `${(c.passRate * 100).toFixed(0)}%` : "—"}
                    </td>
                    <td className="td tabular text-right text-body">
                      {c.excellentRate != null ? `${(c.excellentRate * 100).toFixed(0)}%` : "—"}
                    </td>
                    <td className="td">
                      {c.weakest ? (
                        <span className="flex items-center gap-1.5">
                          <span className="text-body">{c.weakest.label}</span>
                          <span className="num text-grade-fail">{c.weakest.value?.toFixed(0)}</span>
                        </span>
                      ) : (
                        <span className="text-sub">—</span>
                      )}
                    </td>
                    <td className="td">
                      {c.strongest ? (
                        <span className="flex items-center gap-1.5">
                          <span className="text-body">{c.strongest.label}</span>
                          <span className="num text-grade-excellent">
                            {c.strongest.value?.toFixed(0)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-sub">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SectionTitle title="班级列表" desc="点击班级进入总览：等级分布、薄弱项、重点关注名单" />

      {cards.length === 0 ? (
        <Empty title="还没有班级" desc="管理员创建教师账号后，教师可在这里新建班级。" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <Link
              key={c.id}
              href={`/teacher/${c.id}`}
              className="card block overflow-hidden transition-colors hover:border-brand-line"
            >
              <div className="border-b border-line px-4 py-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <form action={renameClass} className="flex items-center gap-1.5">
                      <input type="hidden" name="id" value={c.id} />
                      <input
                        name="name"
                        defaultValue={c.name}
                        className="display w-full rounded-[4px] border border-transparent bg-transparent px-1 py-0.5 text-[16px] leading-tight text-ink hover:border-line focus:border-brand focus:bg-well focus:outline-none"
                      />
                      <button type="submit" className="shrink-0 text-[10.5px] font-semibold text-brand">
                        改名
                      </button>
                    </form>
                    <p className="mt-0.5 text-[11px] text-sub">
                      {c.gradeLabel} · {c.schoolYear} 学年 · {c.studentCount} 人
                    </p>
                  </div>
                  {c.grade && <GradeBadge grade={c.grade} />}
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-line">
                <div className="px-3 py-3">
                  <div className="text-[10.5px] text-sub">已测</div>
                  <div className="num mt-1 text-[17px] leading-none text-ink">
                    {c.tested}
                    <span className="text-[10.5px] font-normal text-sub">/{c.studentCount}</span>
                  </div>
                </div>
                <div className="px-3 py-3">
                  <div className="text-[10.5px] text-sub">均分</div>
                  <div className="num mt-1 text-[17px] leading-none text-ink">
                    {c.avg != null ? c.avg.toFixed(1) : "—"}
                  </div>
                </div>
                <div className="px-3 py-3">
                  <div className="text-[10.5px] text-sub">达标率</div>
                  <div className="num mt-1 text-[17px] leading-none text-ink">
                    {c.passRate != null ? `${(c.passRate * 100).toFixed(0)}%` : "—"}
                  </div>
                </div>
              </div>

              <div className="border-t border-line bg-canvas px-4 py-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10.5px] text-sub">
                    {c.batchName ? `最新批次：${c.batchName}` : "尚无测试批次"}
                  </p>
                  {c.studentCount === 0 && !c.batchName && (
                    <form action={deleteClass}>
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="text-[10.5px] font-semibold text-sub hover:text-grade-fail">
                        删除
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

    </AppShell>
  );
}
