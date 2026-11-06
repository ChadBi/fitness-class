import { SubmitButton } from "@/components/submit-button";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireTeacherPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { teacherNav } from "@/lib/nav";
import { GradeBadge, Empty } from "@/components/ui";
import { AdviceCard, AdviceSkeleton } from "@/components/advice-card";
import { getOrCreateAdvice } from "@/lib/ai/advice";
import { GRADE_LABEL, STANDARD } from "@/lib/standard";
import { gradeTextClass, type BreakdownRow } from "@/lib/items";
import { RadarChart } from "@/components/charts/radar";
import { LineChart } from "@/components/charts/line";
import { getItemAverages, getStudentHistory, SHORT_ITEM_LABEL } from "@/lib/charts-data";
import { regenerateStudentAdvice } from "./actions";

/** 建议正文独立成块，放进 Suspense，避免 AI 生成拖住整页 */
async function StudentAdvice({
  studentId,
  batchId,
  classId,
}: {
  studentId: string;
  batchId: string;
  classId: string;
}) {
  const advice = await getOrCreateAdvice(studentId, batchId);
  if (!advice) return <Empty title="生成失败" desc="请稍后重试。" />;

  return (
    <AdviceCard
      advice={advice.content}
      fromCache={advice.fromCache}
      fallbackReason={advice.fallbackReason}
      regenerate={
        <form action={regenerateStudentAdvice}>
          <input type="hidden" name="classId" value={classId} />
          <input type="hidden" name="studentId" value={studentId} />
          <input type="hidden" name="batchId" value={batchId} />
          <SubmitButton className="btn-ghost py-1.5 text-[12px]" pendingText="生成中…">
            重新生成
          </SubmitButton>
        </form>
      }
    />
  );
}


export default async function StudentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string; studentId: string }>;
  searchParams: Promise<{ batch?: string }>;
}) {
  const { classId, studentId } = await params;
  const { batch: batchParam } = await searchParams;
  const session = await requireTeacherPage(classId);

  // 学生、班级、批次三者互不依赖，一次并发取完
  const [student, cls, batches] = await Promise.all([
    prisma.student.findFirst({
      where: { id: studentId, classId },
      select: { id: true, name: true, studentNo: true, gender: true, grade: true },
    }),
    prisma.classGroup.findUnique({
      where: { id: classId },
      select: { name: true },
    }),
    prisma.batch.findMany({
      where: { classId, status: { not: "ARCHIVED" } },
      orderBy: { testDate: "desc" },
      select: { id: true, name: true },
    }),
  ]);

  if (!student) notFound();

  if (batches.length === 0) {
    return (
      <AppShell role="TEACHER" userName={session.name} subtitle={cls?.name} nav={teacherNav(classId)}>
        <Empty title="还没有测试批次" desc="先录入成绩，才能生成训练建议。" />
      </AppShell>
    );
  }

  const batch = batches.find((b) => b.id === batchParam) ?? batches[0];
  const result = await prisma.batchResult.findFirst({
    where: { batchId: batch.id, studentId },
  });
  const rows = (result?.itemScores as unknown as BreakdownRow[] | null) ?? [];
  const isExempt = result?.grade === "免测";

  const [classAvg, history] = await Promise.all([
    !isExempt ? getItemAverages(batch.id, student.gender) : Promise.resolve({} as Record<string, number>),
    getStudentHistory(student.id),
  ]);

  const hasRadar = !isExempt && rows.filter((r) => r.score != null).length >= 3;
  const historyPoints = history.filter((h) => h.value != null);
  const hasTrend = historyPoints.length >= 2;

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle={`${cls?.name} · ${GRADE_LABEL[student.grade]}`}
      nav={teacherNav(classId)}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[12px] text-sub print:hidden">
        <Link href="/teacher" className="hover:text-ink">
          我的班级
        </Link>
        <span className="text-line-strong">/</span>
        <Link href={`/teacher/${classId}`} className="hover:text-ink">
          {cls?.name}
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">{student.name}</span>
      </div>

      {/* 学生概览 */}
      <div className="card relative mb-4 overflow-hidden">
        {/* 背后一团很淡的主色光，只在概览卡里出现，突出「这个人」 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 h-56 w-72 rounded-full bg-glow/10 blur-3xl print:hidden"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-4 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h2 className="display-brand text-[24px] leading-none">{student.name}</h2>
              <span className="text-[11.5px] text-sub">
                <span className="tabular">{student.studentNo}</span> · {student.gender === "M" ? "男" : "女"} ·{" "}
                {GRADE_LABEL[student.grade]}
              </span>
            </div>
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-line bg-well px-2 py-0.5 text-[11px] text-sub">
              <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
              {batch.name}
            </p>
          </div>
          <div className="flex items-end gap-4">
            <div>
              <div className="eyebrow">总分</div>
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`num text-[40px] leading-none ${gradeTextClass(result?.grade)}`}
                >
                  {result?.grade === "免测"
                    ? "免测"
                    : result?.totalScore != null
                    ? result.totalScore.toFixed(1)
                    : "—"}
                </span>
                {result?.grade !== "免测" && result?.totalScore != null && (
                  <span className="text-[11px] text-sub">分</span>
                )}
              </div>
            </div>
            <GradeBadge grade={result?.grade} />
          </div>
        </div>

        {rows.length > 0 && (
          <div className="grid grid-cols-2 divide-x divide-line border-t border-line sm:grid-cols-4 lg:grid-cols-8">
            {rows.map((r) => {
              const meta = STANDARD.items[r.code];
              const display =
                r.raw == null
                  ? "—"
                  : meta?.type === "TIME"
                  ? `${Math.floor(r.raw / 60)}'${String(Math.round(r.raw % 60)).padStart(2, "0")}"`
                  : r.code === "bmi"
                  ? Number(r.raw).toFixed(1)
                  : String(r.raw);
              return (
                <div key={r.code} className="border-b border-line px-3 py-2.5 transition-colors hover:bg-brand/[0.03]">
                  <div className="truncate text-[10.5px] text-sub">{r.name}</div>
                  <div className="mt-1 flex items-baseline">
                    <span className="num text-[16px] leading-none text-ink">{display}</span>
                    {r.score != null && (
                      <span
                        className={`num ml-1.5 text-[11.5px] leading-none ${
                          r.score >= 80
                            ? "text-grade-good"
                            : r.score >= 60
                            ? "text-grade-pass"
                            : "text-grade-fail"
                        }`}
                      >
                        {r.score}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {(hasRadar || hasTrend) && (
        <div className={`mb-4 grid gap-4 ${hasRadar && hasTrend ? "lg:grid-cols-2" : ""}`}>
          {hasRadar && (
            <div className="card px-4 pb-2 pt-3.5">
              <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="display text-[15px]">体质画像</h2>
                  <p className="mt-1 text-[11.5px] text-sub">各项得分，虚线为同性别班级均值</p>
                </div>
              </div>
              <RadarChart
                axes={rows.map((r) => ({ label: SHORT_ITEM_LABEL[r.code] ?? r.name }))}
                series={[
                  {
                    label: "本人",
                    values: rows.map((r) => r.score),
                    color: "rgb(var(--c-glow))",
                    primary: true,
                  },
                  {
                    label: "班级均值",
                    values: rows.map((r) => classAvg[r.code] ?? null),
                    color: "rgb(var(--c-s400))",
                    dashed: true,
                  },
                ]}
                showValues
              />
            </div>
          )}

          {hasTrend && (
            <div className="card px-4 pb-2 pt-3.5">
              <h2 className="display text-[15px]">历次总分</h2>
              <p className="mt-1 text-[11.5px] text-sub">
                共 {historyPoints.length} 次体测 · 虚线为达标线 60 / 评优线 80
              </p>
              <LineChart
                points={history.map((h) => ({ label: h.label, value: h.value }))}
                refs={[
                  { value: 80, label: "评优", color: "rgb(var(--c-glow))" },
                  { value: 60, label: "达标", color: "rgb(var(--c-pass))" },
                ]}
              />
            </div>
          )}
        </div>
      )}

      {result && result.grade !== "免测" ? (
        <Suspense fallback={<AdviceSkeleton hint="正在生成该生的训练建议…" />}>
          <StudentAdvice studentId={studentId} batchId={batch.id} classId={classId} />
        </Suspense>
      ) : (
        <Empty
          title={result?.grade === "免测" ? "该生本次免测" : "暂无成绩"}
          desc={result?.grade === "免测" ? "免测不计入总分，不生成训练建议。" : "录入成绩后可生成建议。"}
        />
      )}
    </AppShell>
  );
}
