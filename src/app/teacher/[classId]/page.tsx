import { SubmitButton } from "@/components/submit-button";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { StatStrip, GradeBadge, SectionTitle, Empty } from "@/components/ui";
import { getClassInsight, computeRadarForBatches, HONOR_LINE } from "@/lib/insight";
import { GRADE_LABEL } from "@/lib/standard";
import { gradeTextClass } from "@/lib/items";
import { findClassBrief } from "@/lib/ai/brief";
import { aiConfig } from "@/lib/ai/client";
import { BriefCard, BriefEmpty } from "@/components/brief-card";
import { LineChart } from "@/components/charts/line";
import { DonutChart } from "@/components/charts/donut";
import { GroupedBarChart } from "@/components/charts/grouped-bar";
import { RadarChart } from "@/components/charts/radar";
import { BarChart } from "@/components/charts/bar";
import { getClassHistory } from "@/lib/charts-data";
import { generateBrief } from "./brief-actions";
import type { Grade } from "@prisma/client";


export default async function ClassOverview({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<{ batch?: string }>;
}) {
  const { classId } = await params;
  const { batch: batchParam } = await searchParams;
  const session = await requireTeacherPage(classId);

  // 班级、批次、年级三件事互不依赖，一次并发取完
  const [cls, batches, firstStudent] = await Promise.all([
    prisma.classGroup.findUnique({
      where: { id: classId },
      select: { id: true, name: true, schoolYear: true },
    }),
    prisma.batch.findMany({
      where: { classId, status: { not: "ARCHIVED" } },
      orderBy: { testDate: "desc" },
      select: { id: true, name: true, testDate: true },
    }),
    prisma.student.findFirst({
      where: { classId },
      select: { grade: true },
      orderBy: { studentNo: "asc" },
    }),
  ]);

  if (!cls) notFound();
  const gradeLabel = firstStudent ? GRADE_LABEL[firstStudent.grade as Grade] : "—";

  if (batches.length === 0) {
    return (
      <AppShell role="TEACHER" userName={session.name} subtitle={cls.name} nav={teacherNav(classId)}>
        <Empty
          title="还没有测试批次"
          desc="先去成绩录入页创建一个批次，录入成绩后这里会自动生成分析。"
        />
        <div className="mt-4 text-center">
          <Link href={`/teacher/${classId}/entry`} className="btn-primary">
            去创建批次并录入
          </Link>
        </div>
      </AppShell>
    );
  }

  const batch = batches.find((b) => b.id === batchParam) ?? batches[0];

  // 上一批次直接从已排序的列表里取，省两次查询
  const idx = batches.findIndex((b) => b.id === batch.id);
  const prevBatch = idx >= 0 && idx + 1 < batches.length ? batches[idx + 1] : null;

  // 历次批次：当前批次往前最多 2 个
  const historyBatches = batches.filter((b) => b.id !== batch.id).slice(0, 2);

  // 其它班级：同一位教师名下，各取最新批次，最多 2 个，用于横向对比
  const siblingClasses = await prisma.classGroup.findMany({
    where: {
      NOT: { id: classId },
      ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
    },
    select: {
      id: true,
      name: true,
      batches: { orderBy: { testDate: "desc" }, take: 1, select: { id: true } },
    },
    take: 2,
  });
  const siblingBatches = siblingClasses
    .filter((c) => c.batches[0])
    .map((c) => ({ classId: c.id, name: c.name, batchId: c.batches[0].id }));

  const radarMap = await computeRadarForBatches([
    batch.id,
    ...historyBatches.map((b) => b.id),
    ...siblingBatches.map((b) => b.batchId),
  ]);

  const [ins, brief, classHistory] = await Promise.all([
    getClassInsight(classId, batch.id, { prevBatch }),
    findClassBrief(batch.id),
    getClassHistory(classId),
  ]);
  const aiOn = aiConfig().enabled;
  const trendPoints = classHistory.filter((h) => h.value != null);


  const briefMeta = `${cls.name} · ${batch.name} · 实测 ${ins.tested} 人 · 均分 ${
    ins.avg?.toFixed(1) ?? "—"
  } 分 · 达标率 ${ins.passRate != null ? (ins.passRate * 100).toFixed(1) + "%" : "—"}`;

  const briefForm = (
    <form action={generateBrief}>
      <input type="hidden" name="classId" value={classId} />
      <input type="hidden" name="batchId" value={batch.id} />
      <SubmitButton className="btn-primary py-1.5 text-[12px]" pendingText="生成中…（约 15 秒）">
        {brief ? "重新生成" : "生成班级简报"}
      </SubmitButton>
    </form>
  );

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle={`${cls.name} · ${gradeLabel}`}
      nav={teacherNav(classId)}
    >
      {/* 面包屑 + 操作 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] text-sub">
          <Link href="/teacher" className="hover:text-ink">
            我的班级
          </Link>
          <span className="text-line-strong">/</span>
          <span className="font-semibold text-ink">{cls.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/teacher/${classId}/print?batch=${batch.id}`}
            className="btn-ghost py-1.5 text-[12px]"
          >
            成绩单
          </Link>
          <a
            href={`/teacher/${classId}/export?batch=${batch.id}`}
            className="btn-ghost py-1.5 text-[12px]"
            download
          >
            导出成绩
          </a>
          <Link href={`/teacher/${classId}/entry?batch=${batch.id}`} className="btn-primary py-1.5 text-[12px]">
            录入成绩
          </Link>
        </div>
      </div>

      {/* 批次切换 */}
      {batches.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {batches.map((b) => (
            <Link
              key={b.id}
              href={`/teacher/${classId}?batch=${b.id}`}
              aria-current={b.id === batch.id ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                b.id === batch.id
                  ? "border-brand-line bg-brand-soft text-brand shadow-glow"
                  : "border-line bg-card text-sub hover:border-line-strong hover:text-ink"
              }`}
            >
              {b.name}
            </Link>
          ))}
        </div>
      )}

      {/* 指标卡 */}
      <StatStrip
        className="mb-6"
        items={[
          {
            label: "实测人数",
            value: ins.tested,
            unit: "人",
            hint: `共 ${ins.totalStudents} 人，免测 ${ins.exempt} 人`,
          },
          {
            label: "班级均分",
            value: ins.avg != null ? ins.avg.toFixed(1) : "—",
            unit: ins.avg != null ? "分" : undefined,
            hint:
              ins.prev?.avg != null && ins.avg != null
                ? `上批 ${ins.prev.avg.toFixed(1)}，${ins.avg >= ins.prev.avg ? "↑" : "↓"} ${Math.abs(ins.avg - ins.prev.avg).toFixed(1)}`
                : "无历史批次可比",
          },
          {
            label: "达标率",
            value: ins.passRate != null ? `${(ins.passRate * 100).toFixed(1)}%` : "—",
            hint: `不及格 ${ins.distribution["不及格"]} 人`,
            tone: (ins.passRate != null && ins.passRate < 0.9 ? "warn" : "good") as "warn" | "good",
          },
          {
            label: "优秀率",
            value: ins.excellentRate != null ? `${(ins.excellentRate * 100).toFixed(1)}%` : "—",
            hint: `达评优线（${HONOR_LINE} 分）${ins.honorRate != null ? (ins.honorRate * 100).toFixed(0) : "—"}%`,
          },
        ]}
      />

      {/* 班级简报 */}
      <div className="mb-4">
        {brief ? (
          <BriefCard
            brief={brief}
            meta={briefMeta}
            fallbackReason={brief.fallbackReason}
            regenerate={briefForm}
          />
        ) : (
          <BriefEmpty generate={briefForm} enabled={aiOn} />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        {/* 等级分布 */}
        <div className="card p-4 lg:col-span-2">
          <SectionTitle title="等级分布" desc={`${batch.name} · 实测 ${ins.tested} 人`} />
          <DonutChart
            centerValue={ins.tested ? `${((ins.passRate ?? 0) * 100).toFixed(0)}%` : "—"}
            centerLabel="达标率"
            slices={[
              { label: "优秀", value: ins.distribution["优秀"], color: "rgb(var(--c-excellent))" },
              { label: "良好", value: ins.distribution["良好"], color: "rgb(var(--c-good))" },
              { label: "及格", value: ins.distribution["及格"], color: "rgb(var(--c-pass))" },
              { label: "不及格", value: ins.distribution["不及格"], color: "rgb(var(--c-fail))" },
            ]}
          />

          {ins.delta && (
            <div className="mt-4 rounded-btn border border-line bg-well px-3 py-2.5">
              <p className="text-[11px] font-semibold text-ink">较「{ins.prev?.name}」</p>
              <p className="mt-1 text-[11.5px] text-sub">
                进步 <b className="text-grade-excellent">{ins.delta.improved}</b> 人 · 退步{" "}
                <b className="text-grade-fail">{ins.delta.declined}</b> 人 · 持平{" "}
                <b className="text-ink">{ins.delta.same}</b> 人
              </p>
            </div>
          )}
        </div>

      {/* 薄弱项 */}
        <div className="card p-4 lg:col-span-3">
          <SectionTitle
            title="薄弱项"
            desc="男女各取平均得分最低的 2 项（项目不同，混在一起排序会让一方整体消失）"
          />
          {ins.itemStats.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-sub">暂无数据</p>
          ) : (
            <div className="space-y-2">
              {ins.weakItems.map((it, i) => (
                <div key={`${it.code}-${it.gender}`} className="flex items-center gap-2.5">
                  <span className="num w-4 text-[12px] text-sub">{i + 1}</span>
                  <span className="w-[92px] truncate text-[12px] font-medium text-ink">{it.name}</span>
                  <span className="w-6 text-[10px] text-sub">{it.gender === "M" ? "男" : "女"}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full border border-line/60 bg-well">
                    <div
                      className={`h-full rounded-full ${
                        it.avgScore >= 90
                          ? "bg-grade-excellent"
                          : it.avgScore >= 80
                          ? "bg-grade-good"
                          : it.avgScore >= 60
                          ? "bg-grade-pass"
                          : "bg-grade-fail"
                      }`}
                      style={{ width: `${Math.max(2, it.avgScore)}%` }}
                    />
                  </div>
                  <span className="tabular w-11 text-right text-[11.5px] font-bold text-ink">
                    {it.avgScore.toFixed(1)}
                  </span>
                  <span className="tabular w-16 text-right text-[10.5px] text-sub">
                    不及格 {it.failCount}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* 全部项目均分：薄弱项只列 4 项，这里补齐七项，卡片不至于空半截 */}
          <div className="mt-4 border-t border-line pt-3">
            <p className="eyebrow mb-2">
              全部项目均分
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
              {[...ins.itemStats]
                .sort((a, b) => a.avgScore - b.avgScore)
                .map((it) => (
                  <div
                    key={`${it.code}-${it.gender}`}
                    className="flex items-baseline justify-between gap-2"
                  >
                    <span className="truncate text-[11.5px] text-body">
                      {it.name}
                      <span className="ml-1 text-[9.5px] text-sub">
                        {it.gender === "M" ? "男" : "女"}
                      </span>
                    </span>
                    <span className={`num shrink-0 text-[12.5px] ${gradeTextClass(it.avgScore >= 90 ? "优秀" : it.avgScore >= 80 ? "良好" : it.avgScore >= 60 ? "及格" : "不及格")}`}>
                      {it.avgScore.toFixed(1)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>

        {/* 班级画像：三张图并排，把「整体形态」和「结构差异」摊开看 */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <SectionTitle
            title="体质画像"
            desc="七项平均得分，越靠外越强；凹陷处就是短板"
          />
          <RadarChart
            axes={ins.radar.map((r) => ({ label: r.label }))}
            series={[
              {
                label: batch.name,
                values: ins.radar.map((r) => r.value),
                color: "rgb(var(--c-glow))",
                primary: true,
              },
              ...historyBatches.map((b, i) => ({
                label: b.name,
                values: (radarMap.get(b.id) ?? []).map((r) => r.value),
                color: i === 0 ? "rgb(var(--c-s400))" : "rgb(var(--c-track))",
                dashed: true,
              })),
            ]}
          />
        </div>

        <div className="card p-4">
          <SectionTitle
            title="班级对比"
            desc="与同一位教师名下的其它班级比，各取最新批次"
          />
          {siblingBatches.length === 0 ? (
            <p className="py-12 text-center text-[12px] text-sub">
              只带一个班时没有可比对象
            </p>
          ) : (
            <RadarChart
              axes={ins.radar.map((r) => ({ label: r.label }))}
              series={[
                {
                  label: cls.name,
                  values: ins.radar.map((r) => r.value),
                  color: "rgb(var(--c-glow))",
                  primary: true,
                },
                ...siblingBatches.map((c, i) => ({
                  label: c.name,
                  values: (radarMap.get(c.batchId) ?? []).map((r) => r.value),
                  color: i === 0 ? "rgb(var(--c-track))" : "rgb(var(--c-pass))",
                  dashed: true,
                })),
              ]}
            />
          )}
        </div>

        <div className="card p-4">
          <SectionTitle title="分数段分布" desc="看整体是压线及格还是拔尖" />
          <BarChart
            unit="人"
            items={ins.bands.map((b) => ({
              label: b.label,
              value: b.count,
              color:
                b.label === "60 以下"
                  ? "rgb(var(--c-fail))"
                  : b.label === "90 以上"
                  ? "rgb(var(--c-excellent))"
                  : "rgb(var(--c-brand))",
            }))}
          />
          <p className="mt-2 text-[10.5px] leading-relaxed text-sub">
            90 分以上 {ins.bands[4]?.count ?? 0} 人，60 分以下 {ins.bands[0]?.count ?? 0} 人
          </p>
        </div>

        <div className="card p-4">
          <SectionTitle title="男女分项对比" desc="只比男女共有项目，均分 0–100" />
          <GroupedBarChart
            rows={ins.genderCompare.map((r) => ({ label: r.name, a: r.male, b: r.female }))}
            labelA="男生"
            labelB="女生"
          />
        </div>
      </div>

      {/* 班级均分趋势 */}
      {trendPoints.length >= 2 && (
        <div className="mt-4 card px-4 pb-2 pt-3.5">
          <SectionTitle
            title="班级均分趋势"
            desc={`共 ${trendPoints.length} 次体测 · 虚线为达标线 60 / 评优线 80`}
          />
          <LineChart
            points={classHistory.map((h) => ({ label: h.label, value: h.value }))}
            refs={[
              { value: 80, label: "评优", color: "rgb(var(--c-glow))" },
              { value: 60, label: "达标", color: "rgb(var(--c-pass))" },
            ]}
          />
        </div>
      )}

      {/* 重点关注 */}
      <div className="mt-4">
        <SectionTitle
          title="重点关注"
          desc={`总分不及格、单项不及格、或 BMI 异常的学生，共 ${ins.focus.length} 人`}
          action={
            <span className="text-[11px] text-sub">
              另有 {ins.honorGap.length} 人距评优线不足
            </span>
          }
        />
        {ins.focus.length === 0 ? (
          <Empty title="本批次没有需要重点关注的学生" desc="所有学生总分及格且无单项不及格。" />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th w-[92px]">学号</th>
                  <th className="th w-[80px]">姓名</th>
                  <th className="th w-[56px]">性别</th>
                  <th className="th w-[72px] text-right">总分</th>
                  <th className="th w-[80px]">等级</th>
                  <th className="th">问题</th>
                </tr>
              </thead>
              <tbody>
                {ins.focus.slice(0, 30).map((f) => (
                  <tr key={f.id} className="even:bg-well/40">
                    <td className="td tabular text-sub">{f.studentNo}</td>
                    <td className="td font-medium">
                      <Link
                        href={`/teacher/${classId}/student/${f.id}?batch=${batch.id}`}
                        className="text-ink hover:text-brand hover:underline"
                      >
                        {f.name}
                      </Link>
                    </td>
                    <td className="td text-sub">{f.gender === "M" ? "男" : "女"}</td>
                    <td
                      className={`td tabular text-right font-bold ${gradeTextClass(f.grade)}`}
                    >
                      {f.total != null ? f.total.toFixed(1) : "—"}
                    </td>
                    <td className="td">
                      <GradeBadge grade={f.grade} />
                    </td>
                    <td className="td text-[12px] text-body">{f.issues.join("；")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {ins.focus.length > 30 && (
              <div className="border-t border-line bg-well/60 px-3 py-2 text-[11px] text-sub">
                仅显示前 30 人，共 {ins.focus.length} 人
              </div>
            )}
          </div>
        )}
      </div>

      {/* 评优线 */}
      {ins.honorGap.length > 0 && (
        <div className="mt-4">
          <SectionTitle
            title="接近评优线"
            desc="总分 60–80 分之间、无单项不及格。学校「三好学生」等评选要求体测 ≥ 80 分"
          />
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th w-[92px]">学号</th>
                  <th className="th w-[80px]">姓名</th>
                  <th className="th w-[72px] text-right">总分</th>
                  <th className="th w-[80px]">等级</th>
                  <th className="th">差距</th>
                </tr>
              </thead>
              <tbody>
                {ins.honorGap.slice(0, 15).map((f) => (
                  <tr key={f.id} className="even:bg-well/40">
                    <td className="td tabular text-sub">{f.studentNo}</td>
                    <td className="td font-medium">
                      <Link
                        href={`/teacher/${classId}/student/${f.id}?batch=${batch.id}`}
                        className="text-ink hover:text-brand hover:underline"
                      >
                        {f.name}
                      </Link>
                    </td>
                    <td className="td tabular text-right font-bold text-ink">
                      {f.total != null ? f.total.toFixed(1) : "—"}
                    </td>
                    <td className="td">
                      <GradeBadge grade={f.grade} />
                    </td>
                    <td className="td text-[12px] text-body">{f.issues.join("；")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {ins.honorGap.length > 15 && (
              <div className="border-t border-line bg-well/60 px-3 py-2 text-[11px] text-sub">
                仅显示差距最小的 15 人，共 {ins.honorGap.length} 人
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
