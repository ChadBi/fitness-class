import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DeleteVideoButton } from "@/components/aerobics/routine-actions";
import { RoutinePreview } from "@/components/aerobics/routine-preview";
import type { RoutineVideo } from "@/components/aerobics/reference-player";
import { Empty, SectionTitle, StatStrip } from "@/components/ui";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { adminNav, teacherNav } from "@/lib/nav";
import { EXPERIMENTAL_NOTICE } from "@/lib/pose/config";
import { experimentalBand } from "@/lib/pose/scoring-config";
import { formatClock } from "@/lib/pose/live";
import type { RoutineSegment, TemplateMeta } from "@/lib/pose/types";

/**
 * 单个套路的详情：模板回放（骨架 / 示范视频 / 叠加）+ 示范视频信息 + 分段 + 该套路下的训练记录。
 *
 * 训练记录只显示「我带的班」的学生，避免教师之间互相看到对方班级的数据。
 */

function fmtDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${m}-${day}`;
}

function fmtDateTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()}-${fmtDate(d)} ${hh}:${mm}`;
}

/** video/webm;codecs=vp9 → webm */
function videoFormat(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  return base.startsWith("video/") ? base.slice(6) : base || "—";
}

export default async function RoutineDetailPage({
  params,
}: {
  params: Promise<{ routineId: string }>;
}) {
  const { routineId } = await params;
  const session = await requireTeacherPage();

  const routine = await prisma.aerobicRoutine.findUnique({
    where: { id: routineId },
    select: {
      id: true,
      name: true,
      description: true,
      level: true,
      durationMs: true,
      sampleFps: true,
      frameCount: true,
      templateVersion: true,
      segments: true,
      meta: true,
      status: true,
      createdAt: true,
      createdById: true,
      videoPath: true,
      videoMime: true,
      videoBytes: true,
      videoOffsetMs: true,
      videoUploadedAt: true,
    },
  });

  if (!routine) notFound();

  const isAdmin = session.role === "ADMIN";
  const sessions = await prisma.aerobicSession.findMany({
    where: {
      routineId,
      ...(isAdmin ? {} : { student: { class: { teacherId: session.uid } } }),
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      totalScore: true,
      createdAt: true,
      durationMs: true,
      validFrameRatio: true,
      dimensionScores: true,
      student: { select: { name: true, studentNo: true, class: { select: { name: true } } } },
    },
  });

  const meta = routine.meta as unknown as TemplateMeta | null;
  const segments = Array.isArray(routine.segments)
    ? (routine.segments as unknown as RoutineSegment[])
    : [];

  const scored = sessions.filter((s) => s.totalScore !== null);
  const avg =
    scored.length > 0
      ? scored.reduce((a, s) => a + (s.totalScore ?? 0), 0) / scored.length
      : null;

  const previewable = meta && typeof meta.aspect === "number" && meta.aspect > 0;

  const video: RoutineVideo | null =
    routine.videoPath && routine.videoMime && routine.videoUploadedAt
      ? {
          src: `/api/aerobics/routines/${routine.id}/video?v=${routine.videoUploadedAt.getTime()}`,
          mime: routine.videoMime,
          offsetMs: routine.videoOffsetMs,
        }
      : null;
  const fps = Math.round(routine.sampleFps);
  // 接口只允许创建者 / 管理员删视频；非创建者教师不显示操作按钮
  const canManageVideo = isAdmin || routine.createdById === session.uid;

  return (
    <AppShell
      role={session.role}
      userName={session.name}
      subtitle={routine.name}
      nav={isAdmin ? adminNav : teacherNav()}
    >
      <div className="mb-4 flex items-center gap-2 text-[12px] text-sub">
        <Link href="/teacher/aerobics" className="hover:text-ink">
          健美操训练
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">{routine.name}</span>
        {routine.status !== "ACTIVE" && (
          <span className="tag border-grade-line-fail bg-grade-soft-fail text-grade-fail">已停用</span>
        )}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          {previewable ? (
            <RoutinePreview
              routineId={routine.id}
              meta={meta}
              segments={segments}
              sampleFps={routine.sampleFps}
              frameCount={routine.frameCount}
              video={video}
              hasVideo={video !== null}
            />
          ) : (
            <div className="card flex aspect-video items-center justify-center bg-well/60">
              <span className="notice-warn">模板缺少宽高比信息，无法回放</span>
            </div>
          )}
          {routine.description && (
            <p className="mt-2 text-[12.5px] leading-relaxed text-body">{routine.description}</p>
          )}
        </div>

        <div className="space-y-3">
          <StatStrip
            items={[
              { label: "时长", value: formatClock(routine.durationMs) },
              { label: "分段", value: segments.length || "—", unit: "段" },
              { label: "训练", value: sessions.length, unit: "次" },
              { label: "均分", value: avg === null ? "—" : avg.toFixed(1) },
            ]}
          />

          <div className="card px-3.5 py-3">
            <div className="eyebrow">
              模板信息
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
              <div>
                <dt className="text-[11px] text-sub">级别</dt>
                <dd className="text-ink">{routine.level}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-sub">帧数</dt>
                <dd className="num text-ink">{routine.frameCount}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-sub">采样率</dt>
                <dd className="text-ink">
                  <span className="num">{fps}</span>
                  <span className="ml-0.5 text-[11px] text-sub">帧/秒</span>
                  {fps <= 12 && (
                    <span className="mt-0.5 block text-[11px] text-grade-pass">低帧率模板，建议重录</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-sub">模板版本</dt>
                <dd className="num text-ink">v{routine.templateVersion}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-sub">录制宽高比</dt>
                <dd className="num text-ink">
                  {previewable ? meta.aspect.toFixed(2) : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-sub">模型 / 设备</dt>
                <dd className="text-ink">
                  {previewable ? `${meta.model.toUpperCase()} · ${meta.delegate}` : "—"}
                </dd>
              </div>
            </dl>
            {previewable && meta.clampCount > 0 && (
              <p className="mt-2 text-[11px] text-grade-pass">
                录制时有 {meta.clampCount} 个坐标点越界被截断，通常无影响。
              </p>
            )}
          </div>

          <div className="card px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="eyebrow">示范视频</div>
              {video ? (
                <span className="tag border-brand-line bg-brand-soft text-brand">含示范视频</span>
              ) : (
                <span className="tag border-line bg-well text-sub">仅骨架</span>
              )}
            </div>
            {video ? (
              <>
                <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1.5 text-[12px]">
                  <div>
                    <dt className="text-[11px] text-sub">格式</dt>
                    <dd className="num uppercase text-ink">{videoFormat(video.mime)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-sub">大小</dt>
                    <dd className="text-ink">
                      {routine.videoBytes === null ? (
                        "—"
                      ) : (
                        <>
                          <span className="num">{(routine.videoBytes / 1024 / 1024).toFixed(1)}</span>
                          <span className="ml-0.5 text-[11px] text-sub">MB</span>
                        </>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-sub">上传时间</dt>
                    <dd className="num text-ink">
                      {routine.videoUploadedAt ? fmtDateTime(routine.videoUploadedAt) : "—"}
                    </dd>
                  </div>
                </dl>
                {canManageVideo && (
                  <div className="mt-3">
                    <DeleteVideoButton routineId={routine.id} />
                  </div>
                )}
              </>
            ) : (
              <p className="mt-2 text-[12px] leading-relaxed text-sub">
                该模板录制时未保存视频，学生只能看骨架；用新版录制页重录即可同时保存视频。
              </p>
            )}
          </div>

          {segments.length > 0 && (
            <div className="card px-3.5 py-3">
              <div className="eyebrow">
                分段{segments[0]?.auto ? "（按时间自动均分）" : "（教师手动标记）"}
              </div>
              <ol className="mt-2 space-y-1">
                {segments.map((s, i) => (
                  <li key={`${s.name}-${i}`} className="flex justify-between rounded-[6px] px-1.5 py-0.5 text-[12px] even:bg-well/60">
                    <span className="text-body">{s.name}</span>
                    <span className="num text-sub">
                      {formatClock(s.startMs)}–{formatClock(s.endMs)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>

      <SectionTitle
        title="训练记录"
        desc={
          isAdmin
            ? `该套路下全校班级，最近 ${sessions.length} 条`
            : `该套路下我带的班级，最近 ${sessions.length} 条`
        }
      />

      {sessions.length === 0 ? (
        <Empty title="还没有学生练过这套动作" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className="th">时间</th>
                <th className="th">学生</th>
                <th className="th">班级</th>
                <th className="th">总分</th>
                <th className="th">等级</th>
                <th className="th">有效帧</th>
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
                  <td className="td num text-sub">
                    {Math.round(s.validFrameRatio * 100)}%
                  </td>
                  <td className="td num text-sub">{formatClock(s.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="notice mt-4 border-line bg-well text-[11.5px] font-normal leading-relaxed text-sub">
        {EXPERIMENTAL_NOTICE}
      </p>
    </AppShell>
  );
}
