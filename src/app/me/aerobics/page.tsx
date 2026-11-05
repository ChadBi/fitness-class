import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { LineChart } from "@/components/charts/line";
import { Empty, SectionTitle } from "@/components/ui";
import { requireStudentPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { studentNav } from "@/lib/nav";
import { EXPERIMENTAL_NOTICE } from "@/lib/pose/config";
import { experimentalBand } from "@/lib/pose/scoring-config";

/**
 * 学生端健美操训练入口。
 *
 * 与「我的成绩」完全分开：这里的分是试验性的训练参考，
 * 不是国家学生体质健康标准的分数，页面上必须写清楚。
 */

function fmtDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${m}-${day}`;
}

function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default async function AerobicsHome() {
  const session = await requireStudentPage();

  const student = await prisma.student.findUnique({
    where: { id: session.sid },
    select: { id: true, class: { select: { name: true } } },
  });

  if (!student) {
    return (
      <AppShell role="STUDENT" userName={session.name} nav={studentNav}>
        <Empty title="未找到学生档案" desc="请联系任课教师核对账号。" />
      </AppShell>
    );
  }

  const [routines, sessions] = await Promise.all([
    prisma.aerobicRoutine.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        description: true,
        level: true,
        durationMs: true,
        segments: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.aerobicSession.findMany({
      where: { studentId: student.id },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        totalScore: true,
        dimensionScores: true,
        durationMs: true,
        createdAt: true,
        routine: { select: { name: true } },
      },
    }),
  ]);

  const trend = [...sessions]
    .reverse()
    .map((s) => ({ label: fmtDate(s.createdAt), value: s.totalScore ?? null }));

  return (
    <AppShell
      role="STUDENT"
      userName={session.name}
      subtitle={student.class.name}
      nav={studentNav}
    >
      <div className="mb-4">
        <h1 className="display text-[20px]">健美操训练</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-sub">
          摄像头画面只在你自己的浏览器里处理，不上传任何视频。训练结束后只保存分数与分析结果。
        </p>
      </div>

      <p className="mb-4 rounded-btn border border-line bg-well px-3 py-2 text-[11.5px] leading-relaxed text-sub">
        {EXPERIMENTAL_NOTICE}
      </p>

      <SectionTitle title="可用套路" desc="点击进入训练，跟着标准动作做完整段" />

      {routines.length === 0 ? (
        <Empty
          title="老师还没有录入标准动作"
          desc="教师端录制一套标准动作后，这里会出现可训练的套路。"
        />
      ) : (
        <div className="mb-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {routines.map((r) => {
            const segCount = Array.isArray(r.segments) ? r.segments.length : 0;
            return (
              <Link
                key={r.id}
                href={`/me/aerobics/${r.id}`}
                className="card px-4 py-3.5 transition-colors hover:border-line-strong"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[14px] font-semibold text-ink">{r.name}</span>
                  <span className="tag border-line text-sub">{fmtDuration(r.durationMs)}</span>
                </div>
                {r.description && (
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-sub">
                    {r.description}
                  </p>
                )}
                <p className="mt-2 text-[11px] text-sub">
                  {segCount > 0 ? `${segCount} 段` : "未分段"} · 需全身入镜
                </p>
              </Link>
            );
          })}
        </div>
      )}

      <SectionTitle title="我的训练记录" desc="最近 12 次" />

      {sessions.length === 0 ? (
        <Empty title="还没有训练记录" desc="完成一次训练后，成绩会出现在这里。" />
      ) : (
        <>
          {trend.length >= 2 && (
            <div className="card mb-3 px-3 py-3">
              <LineChart points={trend} color="rgb(var(--c-brand))" />
            </div>
          )}

          <div className="card overflow-hidden">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">日期</th>
                  <th className="th">套路</th>
                  <th className="th">总分</th>
                  <th className="th">等级</th>
                  <th className="th">用时</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="td num text-sub">{fmtDate(s.createdAt)}</td>
                    <td className="td text-ink">{s.routine.name}</td>
                    <td className="td num font-bold">
                      {s.totalScore === null ? (
                        <span className="text-sub">未评分</span>
                      ) : (
                        s.totalScore.toFixed(1)
                      )}
                    </td>
                    <td className="td">
                      {s.totalScore === null ? (
                        <span className="text-sub">—</span>
                      ) : (
                        <span className="tag border-line text-body">
                          {experimentalBand(s.totalScore)}
                        </span>
                      )}
                    </td>
                    <td className="td num text-sub">{fmtDuration(s.durationMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </AppShell>
  );
}
