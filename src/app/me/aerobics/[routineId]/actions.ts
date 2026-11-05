"use server";

/**
 * 提交一次健美操训练记录。
 *
 * 服务端只做三件事：确认是本人、校验数据形状、落到自己的账户下。
 * **不重算分数**——浏览器端算分需要原始关键点序列，
 * 而按设计我们不上传关键点（体积与隐私都不划算）。
 * 因此分数标记为 source=CLIENT：可被篡改，只能作训练参考，
 * 要用于考核必须先做教师复核（本期不做，文档里写明）。
 *
 * 这里**不写审计日志**：学生每次训练都会提交一条，量大且都是本人操作，
 * 而 AerobicSession 行本身就带 studentId + createdAt，追问时已经够用。
 * 审计只留给「录制/停用模板」这类影响所有学生的低频操作。
 * 将来若真的做正式考核，需要的是带签名的采集链路，而不是给这条加日志。
 */

import { revalidatePath } from "next/cache";
import { ForbiddenError, UnauthorizedError, assertStudent } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { firstIssue, submitSessionSchema, type SubmitSessionInput } from "@/lib/pose/validate";

export type SubmitSessionResult = { ok: true; id: string } | { ok: false; error: string };

export async function submitAerobicSession(
  input: SubmitSessionInput
): Promise<SubmitSessionResult> {
  try {
    const session = await assertStudent();

    const parsed = submitSessionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: firstIssue(parsed.error) };
    }
    const d = parsed.data;

    const [routine, student] = await Promise.all([
      prisma.aerobicRoutine.findUnique({
        where: { id: d.routineId },
        select: { id: true, status: true, templateVersion: true },
      }),
      prisma.student.findUnique({
        where: { id: session.sid },
        select: { id: true, classId: true },
      }),
    ]);

    if (!routine || routine.status !== "ACTIVE") {
      return { ok: false, error: "该套路不存在或已停用" };
    }
    if (!student) {
      return { ok: false, error: "未找到学生档案，请联系老师" };
    }

    // 模板在训练过程中被教师重录过：分数口径已经变了，不该硬记到新模板名下
    if (routine.templateVersion !== d.templateVersion) {
      return {
        ok: false,
        error: "该套路刚刚被更新，本次结果的口径与当前模板不一致，请重新训练",
      };
    }

    const created = await prisma.aerobicSession.create({
      data: {
        routineId: routine.id,
        studentId: student.id,
        classId: student.classId,
        totalScore: d.totalScore,
        dimensionScores: d.dimensions,
        segmentScores: d.segmentScores,
        feedback: d.feedback,
        durationMs: d.durationMs,
        validFrameRatio: d.validFrameRatio,
        avgInferFps: d.avgInferFps,
        sampleFps: d.sampleFps,
        templateVersion: d.templateVersion,
        scoringVersion: d.scoringVersion,
        deviceInfo: d.deviceInfo ?? undefined,
      },
      select: { id: true },
    });

    revalidatePath("/me/aerobics");
    revalidatePath(`/me/aerobics/${routine.id}`);

    return { ok: true, id: created.id };
  } catch (err) {
    if (err instanceof UnauthorizedError) return { ok: false, error: "登录已失效，请重新登录" };
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    console.error("[aerobics submit]", err);
    return { ok: false, error: "保存失败，请稍后重试" };
  }
}
