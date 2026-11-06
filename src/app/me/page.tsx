import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { studentNav } from "@/lib/nav";
import { GradeBadge, SectionTitle, Empty } from "@/components/ui";
import { GRADE_LABEL, STANDARD } from "@/lib/standard";
import { gradeBadgeClass, gradeTextClass, type BreakdownRow } from "@/lib/items";
import { RadarChart } from "@/components/charts/radar";
import { LineChart } from "@/components/charts/line";
import { LossBarChart } from "@/components/charts/loss-bar";
import { ChartStyle } from "@/components/charts/theme";
import { getItemAverages, getStudentHistory, SHORT_ITEM_LABEL } from "@/lib/charts-data";

/** 总分标尺：满分 120（标准分 100 + 附加分），刻度对应及格 / 良好 / 优秀 / 标准满分 */
const GAUGE_MAX = 120;
const GAUGE_TICKS = [60, 80, 90, 100];

/** 等级 → 条形色（同时给 text 色，供 currentColor 光晕使用） */
function gradeBarClass(grade: string | null | undefined): string {
  switch (grade) {
    case "优秀":
      return "bg-grade-excellent text-grade-excellent";
    case "良好":
      return "bg-grade-good text-grade-good";
    case "及格":
      return "bg-grade-pass text-grade-pass";
    case "不及格":
      return "bg-grade-fail text-grade-fail";
    default:
      return "bg-brand text-brand";
  }
}

/** 单项得分 → 条形色，阈值与原表格一致 */
function scoreBarClass(pct: number): string {
  return pct >= 90
    ? "bg-grade-excellent text-grade-excellent"
    : pct >= 80
    ? "bg-grade-good text-grade-good"
    : pct >= 60
    ? "bg-grade-pass text-grade-pass"
    : "bg-grade-fail text-grade-fail";
}


export default async function StudentHome({
  searchParams,
}: {
  searchParams: Promise<{ batch?: string }>;
}) {
  const sp = await searchParams;
  const session = await requireStudentPage();

  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    include: { class: { select: { name: true, schoolYear: true } } },
  });

  if (!student) {
    return (
      <AppShell role="STUDENT" userName={session.name} nav={studentNav}>
        <Empty title="未找到学生档案" desc="请联系任课教师核对账号。" />
      </AppShell>
    );
  }

  // 该生的全部批次：既能看最新，也能翻历史
  const allBatches = await prisma.batch.findMany({
    where: { classId: student.classId, status: "ACTIVE" },
    orderBy: { testDate: "desc" },
    select: { id: true, name: true, testDate: true },
  });

  // 指定了批次就用它，否则用最新一批
  const pickedId =
    sp.batch && allBatches.some((b) => b.id === sp.batch) ? sp.batch : allBatches[0]?.id;

  const batch = pickedId
    ? await prisma.batch.findUnique({
        where: { id: pickedId },
        include: { results: { where: { studentId: student.id } } },
      })
    : null;

  const result = batch?.results[0] ?? null;

  // 百分位：本批次本班已评分学生中，低于我的人数占比
  let percentile: number | null = null;
  if (batch && result?.totalScore != null) {
    const all = await prisma.batchResult.findMany({
      where: { batchId: batch.id, grade: { not: "免测" }, totalScore: { not: null } },
      select: { totalScore: true },
    });
    if (all.length > 1) {
      const mine = result.totalScore;
      const below = all.filter((r) => (r.totalScore ?? 0) < mine).length;
      percentile = below / (all.length - 1);
    }
  }

  const rows = (result?.itemScores as unknown as BreakdownRow[] | null) ?? [];
  const isExempt = result?.grade === "免测";

  // 画图用的两份数据，和主查询并发
  const [classAvg, history] = await Promise.all([
    batch && !isExempt
      ? getItemAverages(batch.id, student.gender)
      : Promise.resolve({} as Record<string, number>),
    getStudentHistory(student.id),
  ]);

  const scored = rows.filter((r) => r.score != null);
  const hasRadar = !isExempt && scored.length >= 3;
  const historyPoints = history.filter((h) => h.value != null);
  const hasTrend = historyPoints.length >= 2;

  /**
   * 提分空间：每项失分 = 权重% × (100 − 得分) / 100，按失分降序。
   * 权重高的项目即使得分不算差，失分也可能比权重低的弱项更多——
   * 这是雷达图看不出来的，所以单独画一张。
   */
  const losses = rows
    .filter((r) => r.score != null && r.weight > 0)
    .map((r) => ({
      label: SHORT_ITEM_LABEL[r.code] ?? r.name,
      loss: (r.weight * (100 - (r.score ?? 0))) / 100,
      score: r.score ?? 0,
    }))
    .sort((a, b) => b.loss - a.loss);

  const totalLoss = losses.reduce((s, l) => s + l.loss, 0);
  // 总失分不足 1 分时不画：全是空条，没有信息量
  const hasLoss = !isExempt && losses.length >= 3 && totalLoss >= 1;

  // 单项表格与手机列表共用的展示值
  const itemRows = rows.map((r) => {
    const meta = STANDARD.items[r.code];
    const unit = meta?.unit ?? "";
    const display =
      r.raw == null
        ? "—"
        : meta?.type === "TIME"
        ? `${Math.floor(r.raw / 60)}'${String(r.raw % 60).padStart(2, "0")}"`
        : r.code === "bmi"
        ? Number(r.raw).toFixed(1)
        : String(r.raw);
    const showUnit = display !== "—" && !!unit && unit !== "s";
    return { r, unit, display, showUnit, pct: r.score ?? 0 };
  });

  // 英雄区用到的派生值（只是展示换算，不改变口径）
  const total = !isExempt ? result?.totalScore ?? null : null;
  const topPct = percentile != null ? Math.round((1 - percentile) * 100) : null;
  const gaugePct = total != null ? Math.min(100, Math.max(0, (total / GAUGE_MAX) * 100)) : 0;

  return (
    <AppShell
      role="STUDENT"
      userName={session.name}
      subtitle={`${student.class.name} · ${GRADE_LABEL[student.grade]}`}
      nav={studentNav}
    >
      <ChartStyle />

      {/* 批次切换：学生可以回看历史批次。手机上横向滑动，不换行挤成几排 */}
      {allBatches.length > 1 && (
        <div className="-mx-1 mb-4 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 print:hidden">
          <span className="eyebrow mr-1 shrink-0">批次</span>
          {allBatches.map((b) => (
            <Link
              key={b.id}
              href={`/me?batch=${b.id}`}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-[color,background-color,border-color,box-shadow] duration-200 ${
                b.id === pickedId
                  ? "border-brand-line bg-brand-soft text-brand shadow-glow"
                  : "border-line bg-card text-sub hover:border-line-strong hover:text-ink"
              }`}
            >
              {b.name}
            </Link>
          ))}
        </div>
      )}

      {/* 总览：成绩英雄区。总分是整页的主角 */}
      <section className="card relative mb-4 overflow-hidden">
        {/* 很淡的主色径向光晕 + 顶部发丝高光，打印时去掉 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_0%,rgb(var(--c-glow)/0.16),transparent_55%),radial-gradient(70%_60%_at_100%_100%,rgb(var(--c-glow)/0.06),transparent_70%)] print:hidden"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/60 to-transparent print:hidden"
        />

        <div className="relative grid gap-5 px-5 pb-5 pt-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:gap-8">
          <div className="min-w-0">
            <p className="eyebrow">
              {batch ? `${batch.name} · ${batch.testDate.toLocaleDateString("zh-CN")}` : "暂无测试批次"}
            </p>

            <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2">
              <span
                className={`num text-[72px] leading-[0.85] tracking-[-0.02em] sm:text-[88px] ${gradeTextClass(result?.grade)}`}
              >
                {isExempt ? "免测" : result?.totalScore != null ? result.totalScore.toFixed(1) : "—"}
              </span>
              <div className="flex items-center gap-2 pb-1.5">
                {!isExempt && result?.totalScore != null && (
                  <span className="text-[13px] font-semibold text-sub">分</span>
                )}
                {result?.grade ? (
                  <span className={`tag px-2 py-0.5 text-[12.5px] ${gradeBadgeClass(result.grade)}`}>
                    {result.grade}
                  </span>
                ) : (
                  <GradeBadge grade={result?.grade} />
                )}
              </div>
            </div>

            {/* 标尺：总分落在 0–120 的哪里，刻度是及格 / 良好 / 优秀 / 满分线 */}
            {total != null && (
              <div className="mt-4 max-w-[520px]" aria-hidden="true">
                <div className="relative h-2 rounded-full bg-well ring-1 ring-inset ring-line">
                  <div
                    className={`cx-grow-x absolute inset-y-0 left-0 rounded-full shadow-[0_0_14px_-2px_currentColor] ${gradeBarClass(result?.grade)}`}
                    style={{ width: `${Math.max(2, gaugePct)}%` }}
                  />
                  {GAUGE_TICKS.map((t) => (
                    <span
                      key={t}
                      className="absolute -top-1 bottom-[-4px] w-px bg-line-strong"
                      style={{ left: `${(t / GAUGE_MAX) * 100}%` }}
                    />
                  ))}
                </div>
                <div className="relative mt-1.5 h-3 text-[9.5px] text-sub">
                  {GAUGE_TICKS.map((t) => (
                    <span
                      key={t}
                      className="num absolute -translate-x-1/2"
                      style={{ left: `${(t / GAUGE_MAX) * 100}%` }}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {result && !isExempt && (
            <dl className="grid grid-cols-3 overflow-hidden rounded-btn border border-line bg-well/70 md:min-w-[330px]">
              <div className="px-3 py-3 sm:px-4">
                <dt className="eyebrow">标准分</dt>
                <dd className="num mt-1.5 text-[24px] leading-none text-ink sm:text-[26px]">
                  {result.standardScore?.toFixed(1) ?? "—"}
                </dd>
              </div>
              <div className="border-l border-line px-3 py-3 sm:px-4">
                <dt className="eyebrow">附加分</dt>
                <dd
                  className={`num mt-1.5 text-[24px] leading-none sm:text-[26px] ${
                    (result.bonusScore ?? 0) > 0 ? "text-grade-excellent" : "text-ink"
                  }`}
                >
                  {result.bonusScore ?? 0}
                </dd>
              </div>
              <div className="border-l border-line px-3 py-3 sm:px-4">
                <dt className="eyebrow">班级百分位</dt>
                <dd className="num mt-1.5 text-[24px] leading-none text-brand sm:text-[26px]">
                  {topPct != null ? `前 ${topPct}%` : "—"}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {isExempt && (
          <p className="relative border-t border-line px-5 py-3 text-[12px] text-sub sm:px-6">
            本学期为免测，不计入总分与班级均分。免测需经教师确认。
          </p>
        )}
      </section>

      {/* 图表：体质画像 + 历次趋势 / 提分空间 */}
      {(hasRadar || hasTrend || hasLoss) && (
        <div
          className={`mb-4 grid gap-4 ${
            hasRadar && (hasTrend || hasLoss) ? "lg:grid-cols-2" : ""
          }`}
        >
          {hasRadar && (
            <div className="card px-4 pb-3 pt-4 sm:px-5">
              <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="display text-[15px] leading-tight">体质画像</h2>
                  <p className="mt-1 text-[11.5px] text-sub">
                    各项得分，虚线为同性别班级均值
                  </p>
                </div>
              </div>
              <RadarChart
                axes={rows.map((r) => ({ label: SHORT_ITEM_LABEL[r.code] ?? r.name }))}
                series={[
                  {
                    label: "本人",
                    values: rows.map((r) => r.score),
                    color: "rgb(var(--c-brand))",
                    primary: true,
                  },
                  {
                    label: "班级均值",
                    values: rows.map((r) => classAvg[r.code] ?? null),
                    color: "rgb(var(--c-sub))",
                    dashed: true,
                  },
                ]}
                showValues
              />
            </div>
          )}

          {(hasTrend || hasLoss) && (
            <div className="card px-4 pb-4 pt-4 sm:px-5">
              {hasTrend && (
                <>
                  <h2 className="display text-[15px] leading-tight">历次总分</h2>
                  <p className="mt-1 text-[11.5px] text-sub">
                    共 {historyPoints.length} 次体测 · 虚线为达标线 60 / 评优线 80
                  </p>
                  <div className="mt-2">
                    <LineChart
                      points={history.map((h) => ({ label: h.label, value: h.value }))}
                      refs={[
                        { value: 80, label: "评优", color: "rgb(var(--c-brand))" },
                        { value: 60, label: "达标", color: "rgb(var(--c-pass))" },
                      ]}
                    />
                  </div>
                </>
              )}

              {hasLoss && (
                <div className={hasTrend ? "mt-3 border-t border-line pt-4" : ""}>
                  <h2 className="display text-[15px] leading-tight">提分空间</h2>
                  <p className="mt-1 text-[11.5px] text-sub">
                    加权失分 = 权重 × (100 − 得分)，越靠上越该先练
                  </p>
                  <LossBarChart rows={losses} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 单项 */}
      <SectionTitle
        title="单项成绩"
        desc={`按《国家学生体质健康标准》${STANDARD.version} 大学组 · ${GRADE_LABEL[student.grade]}权重`}
      />

      {rows.length === 0 ? (
        <Empty title="暂无成绩明细" desc="教师录入成绩后，这里会显示每项的得分与等级。" />
      ) : (
        <>
          {/* 手机：一项一行，得分做主角，不用横向滚动表格 */}
          <ul className="card divide-y divide-line overflow-hidden sm:hidden print:hidden">
            {itemRows.map(({ r, unit, display, showUnit, pct }) => (
              <li key={r.code} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[13.5px] font-semibold text-ink">{r.name}</span>
                  <span className="num shrink-0 text-[22px] leading-none text-ink">{r.score ?? "—"}</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-well ring-1 ring-inset ring-line/60">
                  <div
                    className={`cx-grow-x h-full rounded-full shadow-[0_0_10px_-2px_currentColor] ${scoreBarClass(pct)}`}
                    style={{ width: `${Math.max(2, pct)}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-sub">
                  <span>
                    成绩 <span className="tabular text-body">{display}</span>
                    {showUnit && <span className="ml-0.5 text-[10.5px]">{unit}</span>}
                  </span>
                  <span>
                    权重 <span className="tabular text-body">{r.weight}%</span>
                  </span>
                  <span>
                    加权 <span className="tabular text-body">{r.weighted.toFixed(1)}</span>
                  </span>
                  {r.bonus ? (
                    <span>
                      加分 <span className="tabular font-bold text-grade-excellent">+{r.bonus}</span>
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          {/* 平板及以上 / 打印：完整表格 */}
          <div className="card hidden overflow-hidden sm:block print:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr>
                    <th className="th">项目</th>
                    <th className="th w-[90px] text-right">成绩</th>
                    <th className="th w-[64px] text-right">得分</th>
                    <th className="th w-[60px] text-right">权重</th>
                    <th className="th w-[70px] text-right">加权</th>
                    <th className="th w-[64px] text-right">加分</th>
                    <th className="th w-[150px]">得分分布</th>
                  </tr>
                </thead>
                <tbody>
                  {itemRows.map(({ r, unit, display, showUnit, pct }) => (
                    <tr key={r.code}>
                      <td className="td font-medium text-ink">{r.name}</td>
                      <td className="td tabular text-right text-body">
                        {display}
                        {showUnit && <span className="ml-0.5 text-[10.5px] text-sub">{unit}</span>}
                      </td>
                      <td className="td num text-right text-[16px] text-ink">{r.score ?? "—"}</td>
                      <td className="td tabular text-right text-sub">{r.weight}%</td>
                      <td className="td tabular text-right text-body">{r.weighted.toFixed(1)}</td>
                      <td className="td tabular text-right">
                        {r.bonus ? (
                          <span className="font-bold text-grade-excellent">+{r.bonus}</span>
                        ) : (
                          <span className="text-sub">—</span>
                        )}
                      </td>
                      <td className="td">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-well ring-1 ring-inset ring-line/60">
                          <div
                            className={`cx-grow-x h-full rounded-full shadow-[0_0_10px_-2px_currentColor] ${scoreBarClass(pct)}`}
                            style={{ width: `${Math.max(2, pct)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-sub">
        成绩依据《国家学生体质健康标准（2014 年修订）》大学部分计算，采用阶梯取分：达到某一档的临界值即得该档分数，档位之间不插值。总分 = 标准分（满分 100）+ 附加分（每项最高 10 分），上限 120 分。
      </p>
    </AppShell>
  );
}
