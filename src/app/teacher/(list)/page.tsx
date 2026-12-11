import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav, teacherNav } from "@/lib/nav";
import { StatStrip, GradeBadge, SectionTitle, Empty } from "@/components/ui";
import { GRADE_LABEL } from "@/lib/standard";
import { radarFromResults } from "@/lib/insight";
import { createClass, deleteClass, renameClass } from "./actions";
import { NewClassDialog } from "@/components/new-class-dialog";
import { Notice } from "../_components/notice";
import type { Grade } from "@prisma/client";


export default async function TeacherHome({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; e?: string; n?: string; b?: string }>;
}) {
  const sp = await searchParams;
  const session = await requireTeacherPage();
  const isAdmin = session.role === "ADMIN";

  // ADMIN 看全部班级；TEACHER 仍只看本人班级
  const [classes, teachers] = await Promise.all([
    prisma.classGroup.findMany({
      where: {
        status: "ACTIVE",
        ...(isAdmin ? {} : { teacherId: session.uid }),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        schoolYear: true,
        teacher: { select: { displayName: true } },
        _count: { select: { students: true } },
        batches: {
          where: { status: "ACTIVE" },
          orderBy: { testDate: "desc" },
          take: 1,
          select: { id: true, name: true, testDate: true },
        },
      },
    }),
    isAdmin
      ? prisma.user.findMany({
          where: { role: "TEACHER", status: "ACTIVE" },
          orderBy: { displayName: "asc" },
          select: { id: true, displayName: true, loginName: true },
        })
      : Promise.resolve([] as Array<{ id: string; displayName: string; loginName: string }>),
  ]);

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
    {
      tested: number;
      pass: number;
      excellent: number;
      sum: number;
      /** 四档等级人数，给班级卡片的分布细条用 */
      dist: { 优秀: number; 良好: number; 及格: number; 不及格: number };
      results: typeof allResults;
    }
  >();
  for (const r of allResults) {
    if (!r.grade || r.grade === "免测" || r.totalScore == null) continue;
    const s = statsByBatch.get(r.batchId) ?? {
      tested: 0,
      pass: 0,
      excellent: 0,
      sum: 0,
      dist: { 优秀: 0, 良好: 0, 及格: 0, 不及格: 0 },
      results: [] as typeof allResults,
    };
    s.tested++;
    s.sum += r.totalScore;
    if (r.grade !== "不及格") s.pass++;
    if (r.grade === "优秀") s.excellent++;
    if (r.grade in s.dist) s.dist[r.grade as keyof typeof s.dist]++;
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
      teacherName: c.teacher.displayName,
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
      dist: st?.dist ?? null,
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
    teacher: "请选择一名有效的在职教师作为负责教师。",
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
      role={session.role}
      userName={session.name}
      subtitle={isAdmin ? `教学工作台 · 全校共 ${cards.length} 个班级` : `共 ${cards.length} 个班级`}
      nav={isAdmin ? adminNav : teacherNav()}
      actions={
        <NewClassDialog
          action={createClass}
          error={createError}
          teachers={isAdmin ? teachers : undefined}
        />
      }
    >
      <StatStrip
        className="mb-6"
        items={[
          { label: isAdmin ? "全部班级" : "我的班级", value: cards.length, unit: "个" },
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
        <Notice ok={notice.ok} className="mb-4">
          {notice.text}
        </Notice>
      )}

      {/* 多班对比：只在带 2 个班以上时出现 */}
      {cards.length > 1 && (
        <div className="card mb-4 px-4 py-3.5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="display text-[13.5px]">多班对比</h2>
            <span className="eyebrow">按均分排序 · 最长条为最高分</span>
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
                    <div className="h-2 flex-1 overflow-hidden rounded-full border border-line/60 bg-well">
                      <div
                        className={`h-full rounded-full ${
                          isTop
                            ? "bg-gradient-to-r from-brand-dark to-brand"
                            : "bg-brand/40"
                        }`}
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
          <div className="flex items-baseline justify-between gap-3 px-4 pb-2.5 pt-3.5">
            <h2 className="display text-[13.5px]">班级对比</h2>
            <span className="eyebrow">取各班最新批次 · 点击班级名可进入</span>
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
                  <tr key={c.id} className="even:bg-well/40">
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
        <div className="reveal-stagger grid gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <div
              key={c.id}
              className="card card-interactive group overflow-hidden"
            >
              <div className="relative border-b border-line px-4 py-3.5">
                {/* 顶部发丝高光：hover 时主色亮起 */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-brand/0 via-brand/50 to-brand/0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <form action={renameClass} className="flex items-center gap-1.5">
                      <input type="hidden" name="id" value={c.id} />
                      <input
                        name="name"
                        defaultValue={c.name}
                        className="display w-full rounded-btn border border-transparent bg-transparent px-1.5 py-0.5 text-[16px] leading-tight text-ink transition-colors hover:border-line focus:border-brand focus:bg-well focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="shrink-0 rounded-btn px-1.5 py-0.5 text-[10.5px] font-semibold text-brand transition-colors hover:bg-brand-soft"
                      >
                        改名
                      </button>
                    </form>
                    <p className="mt-1 px-1.5 text-[11px] text-sub">
                      {c.gradeLabel} · {c.schoolYear} 学年 · {c.studentCount} 人
                      {isAdmin ? ` · 负责教师：${c.teacherName}` : ""}
                    </p>
                  </div>
                  {c.grade && <GradeBadge grade={c.grade} />}
                </div>
              </div>

              <Link href={`/teacher/${c.id}`} className="block">
                <div className="grid grid-cols-3 divide-x divide-line">
                  <div className="px-4 py-3">
                    <div className="eyebrow">已测</div>
                    <div className="num mt-1.5 text-[20px] leading-none text-ink">
                      {c.tested}
                      <span className="ml-0.5 text-[11px] text-sub">/{c.studentCount}</span>
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="eyebrow">均分</div>
                    <div className="num mt-1.5 text-[20px] leading-none text-ink">
                      {c.avg != null ? c.avg.toFixed(1) : "—"}
                    </div>
                  </div>
                  <div className="px-4 py-3">
                    <div className="eyebrow">达标率</div>
                    <div
                      className={`num mt-1.5 text-[20px] leading-none ${
                        c.passRate == null
                          ? "text-ink"
                          : c.passRate >= 0.9
                          ? "text-grade-excellent"
                          : c.passRate >= 0.6
                          ? "text-ink"
                          : "text-grade-fail"
                      }`}
                    >
                      {c.passRate != null ? `${(c.passRate * 100).toFixed(0)}%` : "—"}
                    </div>
                  </div>
                </div>

                {c.dist && c.tested > 0 && <GradeStrip dist={c.dist} total={c.tested} />}
              </Link>

              <div className="border-t border-line bg-well/60 px-4 py-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10.5px] text-sub">
                    {c.batchName ? `最新批次：${c.batchName}` : "尚无测试批次"}
                  </p>
                  <div className="flex items-center gap-3">
                    {c.studentCount === 0 && !c.batchName && (
                      <form action={deleteClass}>
                        <input type="hidden" name="id" value={c.id} />
                        <button type="submit" className="text-[10.5px] font-semibold text-sub hover:text-grade-fail">
                          删除
                        </button>
                      </form>
                    )}
                    <Link href={`/teacher/${c.id}`} className="text-[11px] font-semibold text-brand hover:underline">
                      进入总览 →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

    </AppShell>
  );
}

const STRIP_SEGMENTS = [
  { key: "优秀", bar: "bg-grade-excellent", dot: "bg-grade-excellent" },
  { key: "良好", bar: "bg-grade-good", dot: "bg-grade-good" },
  { key: "及格", bar: "bg-grade-pass", dot: "bg-grade-pass" },
  { key: "不及格", bar: "bg-grade-fail", dot: "bg-grade-fail" },
] as const;

/** 班级卡片里的等级分布细条：四段比例 + 人数图例。数据来自已查询的最新批次结果，不额外查库。 */
function GradeStrip({
  dist,
  total,
}: {
  dist: { 优秀: number; 良好: number; 及格: number; 不及格: number };
  total: number;
}) {
  const label = STRIP_SEGMENTS.map((s) => `${s.key} ${dist[s.key]} 人`).join("，");
  return (
    <div className="border-t border-line px-4 py-2.5">
      <div
        role="img"
        aria-label={`等级分布：${label}`}
        className="flex h-1.5 gap-[2px] overflow-hidden rounded-full bg-well"
      >
        {STRIP_SEGMENTS.map((s) =>
          dist[s.key] > 0 ? (
            <span
              key={s.key}
              className={`h-full ${s.bar}`}
              style={{ width: `${(dist[s.key] / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-sub" aria-hidden="true">
        {STRIP_SEGMENTS.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
            {s.key}
            <span className="num text-[11.5px] text-body">{dist[s.key]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
