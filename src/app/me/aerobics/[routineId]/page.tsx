import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { TrainingRoom, type RoutineBrief } from "@/components/aerobics/training-room";
import { requireStudentPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { studentNav } from "@/lib/nav";
import type { RoutineSegment, TemplateMeta } from "@/lib/pose/types";

/**
 * 训练页。
 *
 * 服务端只负责取「套路元信息 + 历史成绩」，
 * 模板帧由浏览器按需拉取并解码——不在服务端把 300KB 的帧数据塞进 RSC payload，
 * 那会让首屏 HTML 凭空多出几百 KB，而且每次都要重新传。
 */

function fmtDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${m}-${day}`;
}

export default async function AerobicsTrainingPage({
  params,
}: {
  params: Promise<{ routineId: string }>;
}) {
  const { routineId } = await params;
  const session = await requireStudentPage();

  const [student, routine] = await Promise.all([
    prisma.student.findUnique({
      where: { id: session.sid },
      select: { id: true, class: { select: { name: true } } },
    }),
    prisma.aerobicRoutine.findUnique({
      where: { id: routineId },
      select: {
        id: true,
        name: true,
        durationMs: true,
        sampleFps: true,
        frameCount: true,
        templateVersion: true,
        segments: true,
        meta: true,
        status: true,
        videoPath: true,
        videoMime: true,
        videoOffsetMs: true,
        videoUploadedAt: true,
      },
    }),
  ]);

  if (!student) notFound();
  if (!routine || routine.status !== "ACTIVE") notFound();

  const history = await prisma.aerobicSession.findMany({
    where: { studentId: student.id, routineId },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { totalScore: true, createdAt: true },
  });

  const meta = routine.meta as unknown as TemplateMeta | null;
  if (!meta || typeof meta.aspect !== "number" || meta.aspect <= 0) {
    return (
      <AppShell
        role="STUDENT"
        userName={session.name}
        subtitle={student.class.name}
        nav={studentNav}
      >
        <div className="card border-grade-line-pass px-5 py-4">
          <div className="text-[13px] font-semibold text-grade-pass">该套路数据不完整</div>
          <p className="mt-1.5 text-[12.5px] text-body">
            模板缺少录制宽高比信息，无法还原角度计算。请让老师重新录制这套动作。
          </p>
        </div>
      </AppShell>
    );
  }

  const segments = Array.isArray(routine.segments)
    ? (routine.segments as unknown as RoutineSegment[])
    : [];

  const brief: RoutineBrief = {
    id: routine.id,
    name: routine.name,
    durationMs: routine.durationMs,
    sampleFps: routine.sampleFps,
    frameCount: routine.frameCount,
    templateVersion: routine.templateVersion,
    segments,
    meta,
    // 视频只给地址，字节由浏览器按 Range 拉取；v= 用上传时间做缓存键，换视频后立即失效
    video:
      routine.videoPath && routine.videoMime && routine.videoUploadedAt
        ? {
            src: `/api/aerobics/routines/${routine.id}/video?v=${routine.videoUploadedAt.getTime()}`,
            mime: routine.videoMime,
            offsetMs: routine.videoOffsetMs,
          }
        : null,
  };

  const trend = [...history].reverse().map((h) => ({
    label: fmtDate(h.createdAt),
    value: h.totalScore ?? null,
  }));

  return (
    <AppShell
      role="STUDENT"
      userName={session.name}
      subtitle={student.class.name}
      nav={studentNav}
    >
      <div className="mb-3 flex items-center gap-2 text-[12px] text-sub">
        <Link href="/me/aerobics" className="transition-colors hover:text-brand">
          健美操训练
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">{routine.name}</span>
      </div>

      <TrainingRoom routine={brief} history={trend} />
    </AppShell>
  );
}
