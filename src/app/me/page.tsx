import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireStudentPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { studentNav } from "@/lib/nav";
import { StatCard, GradeBadge, SectionTitle, Empty } from "@/components/ui";
import { GRADE_LABEL, STANDARD } from "@/lib/standard";
import { gradeTextClass, type BreakdownRow } from "@/lib/items";
import { RadarChart } from "@/components/charts/radar";
import { LineChart } from "@/components/charts/line";
import { LossBarChart } from "@/components/charts/loss-bar";
import { getItemAverages, getStudentHistory, SHORT_ITEM_LABEL } from "@/lib/charts-data";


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

  return (
    <AppShell
      role="STUDENT"
      userName={session.name}
      subtitle={`${student.class.name} · ${GRADE_LABEL[student.grade]}`}
      nav={studentNav}
    >
      {/* 批次切换：学生可以回看历史批次 */}
      {allBatches.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-sub">批次</span>
          {allBatches.map((b) => (
            <Link
              key={b.id}
              href={`/me?batch=${b.id}`}
              className={`rounded-[4px] border px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                b.id === pickedId
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-line text-sub hover:border-line-strong hover:text-ink"
              }`}
            >
              {b.name}
            </Link>
          ))}
        </div>
      )}

      {/* 总览 */}
      <div className="card mb-4 overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <p className="text-[11.5px] text-sub">
              {batch ? `${batch.name} · ${batch.testDate.toLocaleDateString("zh-CN")}` : "暂无测试批次"}
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`num text-[52px] leading-none ${gradeTextClass(result?.grade)}`}
              >
                {isExempt ? "免测" : result?.totalScore != null ? result.totalScore.toFixed(1) : "—"}
              </span>
              {!isExempt && result?.totalScore != null && (
                <span className="text-[12px] text-sub">分</span>
              )}
              <GradeBadge grade={result?.grade} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {result && !isExempt && (
              <>
                <StatCard label="标准分" value={result.standardScore?.toFixed(1) ?? "—"} />
                <StatCard
                  label="附加分"
                  value={result.bonusScore ?? 0}
                  tone={(result.bonusScore ?? 0) > 0 ? "good" : "default"}
                />
                <StatCard
                  label="班级百分位"
                  value={percentile != null ? `前 ${Math.round((1 - percentile) * 100)}%` : "—"}
                />
              </>
            )}
          </div>
        </div>

        {isExempt && (
          <p className="px-5 py-3 text-[12px] text-sub">
            本学期为免测，不计入总分与班级均分。免测需经教师确认。
          </p>
        )}
      </div>

      {/* 图表：体质画像 + 历次趋势 / 提分空间 */}
      {(hasRadar || hasTrend || hasLoss) && (
        <div
          className={`mb-4 grid gap-4 ${
            hasRadar && (hasTrend || hasLoss) ? "lg:grid-cols-2" : ""
          }`}
        >
          {hasRadar && (
            <div className="card px-4 pb-2 pt-3.5">
              <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-bold text-ink">体质画像</h2>
                  <p className="mt-0.5 text-[11.5px] text-sub">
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
                    color: "#4C8DFF",
                    primary: true,
                  },
                  {
                    label: "班级均值",
                    values: rows.map((r) => classAvg[r.code] ?? null),
                    color: "#6C7C95",
                    dashed: true,
                  },
                ]}
                showValues
              />
            </div>
          )}

          {(hasTrend || hasLoss) && (
            <div className="card px-4 pb-3 pt-3.5">
              {hasTrend && (
                <>
                  <h2 className="text-[14px] font-bold text-ink">历次总分</h2>
                  <p className="mt-0.5 text-[11.5px] text-sub">
                    共 {historyPoints.length} 次体测 · 虚线为达标线 60 / 评优线 80
                  </p>
                  <LineChart
                    points={history.map((h) => ({ label: h.label, value: h.value }))}
                    refs={[
                      { value: 80, label: "评优", color: "#4C8DFF" },
                      { value: 60, label: "达标", color: "#D97706" },
                    ]}
                  />
                </>
              )}

              {hasLoss && (
                <div className={hasTrend ? "mt-2 border-t border-line pt-3" : ""}>
                  <h2 className="text-[14px] font-bold text-ink">提分空间</h2>
                  <p className="mt-0.5 text-[11.5px] text-sub">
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
        <div className="card overflow-hidden">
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
              {rows.map((r) => {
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
                const pct = r.score ?? 0;
                return (
                  <tr key={r.code}>
                    <td className="td font-medium text-ink">{r.name}</td>
                    <td className="td tabular text-right text-body">
                      {display}
                      {display !== "—" && unit && unit !== "s" && (
                        <span className="ml-0.5 text-[10.5px] text-sub">{unit}</span>
                      )}
                    </td>
                    <td className="td tabular text-right font-bold text-ink">{r.score ?? "—"}</td>
                    <td className="td tabular text-right text-sub">{r.weight}%</td>
                    <td className="td tabular text-right text-body">{r.weighted.toFixed(1)}</td>
                    <td className="td tabular text-right">
                      {r.bonus ? (
                        <span className="font-bold text-grade-excellent">+{r.bonus}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="td">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 90
                              ? "bg-grade-excellent"
                              : pct >= 80
                              ? "bg-grade-good"
                              : pct >= 60
                              ? "bg-grade-pass"
                              : "bg-grade-fail"
                          }`}
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
</div>
        </div>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-sub">
        成绩依据《国家学生体质健康标准（2014 年修订）》大学部分计算，采用阶梯取分：达到某一档的临界值即得该档分数，档位之间不插值。总分 = 标准分（满分 100）+ 附加分（每项最高 10 分），上限 120 分。
      </p>
    </AppShell>
  );
}
