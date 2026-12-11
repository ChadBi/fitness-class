import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { RoutineActions } from "@/components/aerobics/routine-actions";
import { Empty, SectionTitle, StatStrip } from "@/components/ui";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { adminNav, teacherNav } from "@/lib/nav";
import { EXPERIMENTAL_NOTICE } from "@/lib/pose/config";
import { experimentalBand } from "@/lib/pose/scoring-config";

/**
 * 教师端健美操管理。
 *
 * 注意路由优先级：`/teacher/aerobics` 是静态段，会盖过 `/teacher/[classId]`，
 * 因此它不受班级 layout 的归属校验保护——这里必须自己调 requireTeacherPage()。
 * 学生训练记录按「我带的班」过滤，不是全库可见。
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

export default async function TeacherAerobicsPage() {
  const session = await requireTeacherPage();

  const isAdmin = session.role === "ADMIN";
  const scope = isAdmin ? {} : { student: { class: { teacherId: session.uid } } };

  const [routines, sessions, agg] = await Promise.all([
    prisma.aerobicRoutine.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        level: true,
        durationMs: true,
        sampleFps: true,
        segments: true,
        createdAt: true,
        createdById: true,
        videoPath: true,
        _count: { select: { sessions: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.aerobicSession.findMany({
      where: scope,
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        totalScore: true,
        createdAt: true,
        durationMs: true,
        student: { select: { name: true, studentNo: true, class: { select: { name: true } } } },
        routine: { select: { id: true, name: true } },
      },
    }),
    prisma.aerobicSession.aggregate({
      where: scope,
      _count: { _all: true },
      _avg: { totalScore: true },
    }),
  ]);

  const totalSessions = agg._count._all;
  const avgScore = agg._avg.totalScore;

  return (
    <AppShell
      role={session.role}
      userName={session.name}
      subtitle={isAdmin ? "健美操训练管理 · 全校" : "健美操训练管理"}
      nav={isAdmin ? adminNav : teacherNav()}
      actions={
        <Link href="/teacher/aerobics/record" className="btn-primary">
          录制新套路
        </Link>
      }
    >
      <div className="mb-4">
        <h1 className="display text-[20px]">健美操训练</h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-sub">
          用摄像头录一遍标准动作作为模板，新版录制会同时保存你的示范视频，供学生切换对照；
          学生的动作在浏览器端与模板做时序对齐后评分，学生的摄像头画面不上传。
        </p>
      </div>

      <StatStrip
        className="mb-6"
        items={[
          { label: "可用套路", value: routines.length, unit: "套" },
          { label: "训练次数", value: totalSessions, unit: "次" },
          {
            label: "平均分",
            value: avgScore === null ? "—" : avgScore.toFixed(1),
            hint: "仅统计已评分记录",
          },
        ]}
      />

      <SectionTitle
        title="标准动作模板"
        desc="模板来自教师录制，不是预置数据"
        action={
          <Link href="/teacher/aerobics/record" className="text-[12px] font-semibold text-brand hover:underline">
            录制新套路
          </Link>
        }
      />

      {routines.length === 0 ? (
        <div className="mb-7">
          <Empty
            title="还没有标准动作模板"
            desc="点击「录制新套路」，用摄像头录一遍动作，系统会自动提取 33 个关键点存为模板。"
          />
        </div>
      ) : (
        <div className="card mb-7 overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className="th">套路</th>
                <th className="th">示范</th>
                <th className="th">级别</th>
                <th className="th">时长</th>
                <th className="th">帧率</th>
                <th className="th">分段</th>
                <th className="th">训练次数</th>
                <th className="th">创建</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {routines.map((r) => {
                const segCount = Array.isArray(r.segments) ? r.segments.length : 0;
                const fps = Math.round(r.sampleFps);
                return (
                  <tr key={r.id} className="even:bg-well/40">
                    <td className="td">
                      <Link href={`/teacher/aerobics/${r.id}`} className="font-semibold text-ink hover:text-brand">
                        {r.name}
                      </Link>
                    </td>
                    <td className="td">
                      {r.videoPath ? (
                        <span className="tag border-brand-line bg-brand-soft text-brand">含示范视频</span>
                      ) : (
                        <span className="tag border-line bg-well text-sub">仅骨架</span>
                      )}
                    </td>
                    <td className="td text-sub">{r.level}</td>
                    <td className="td num">{fmtDuration(r.durationMs)}</td>
                    <td className="td">
                      <span className="whitespace-nowrap">
                        <span className="num text-ink">{fps}</span>
                        <span className="ml-0.5 text-[11px] text-sub">帧/秒</span>
                      </span>
                      {fps <= 12 && (
                        <span className="mt-0.5 block whitespace-nowrap text-[11px] text-grade-pass">
                          低帧率模板，建议重录
                        </span>
                      )}
                    </td>
                    <td className="td num">{segCount || "—"}</td>
                    <td className="td num">{r._count.sessions}</td>
                    <td className="td num text-sub">{fmtDate(r.createdAt)}</td>
                    <td className="td text-right">
                      <RoutineActions
                        routineId={r.id}
                        name={r.name}
                        canArchive={isAdmin || r.createdById === session.uid}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      <SectionTitle
        title="学生训练记录"
        desc={isAdmin ? "最近 20 次，包含全校班级" : "最近 20 次，仅包含我带的班级"}
      />

      {sessions.length === 0 ? (
        <Empty title="还没有学生训练" desc="学生完成训练后，记录会出现在这里。" />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">时间</th>
                <th className="th">学生</th>
                <th className="th">班级</th>
                <th className="th">套路</th>
                <th className="th">总分</th>
                <th className="th">等级</th>
                <th className="th">用时</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="even:bg-well/40">
                  <td className="td num text-sub">{fmtDate(s.createdAt)}</td>
                  <td className="td text-ink">
                    {s.student.name}
                    <span className="tabular ml-1.5 text-[11px] text-sub">{s.student.studentNo}</span>
                  </td>
                  <td className="td text-sub">{s.student.class.name}</td>
                  <td className="td text-body">{s.routine.name}</td>
                  <td className="td num text-[14px] text-ink">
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
                      <span className="tag border-line bg-well text-body">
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
      )}

      <p className="notice mt-4 border-line bg-well text-[11.5px] font-normal leading-relaxed text-sub">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" className="mt-[3px] shrink-0" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 7.5v.01" />
        </svg>
        <span>
          {EXPERIMENTAL_NOTICE} 分数由学生浏览器计算，教师可据此观察训练情况，但不应直接作为课程成绩录入。
        </span>
      </p>
    </AppShell>
  );
}
