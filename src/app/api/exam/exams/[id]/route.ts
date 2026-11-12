/** 发布 / 关闭考试。关闭时把未交卷的答卷按已保存答案统一自动提交。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { requireExamTeacher } from "@/lib/exam/access";
import { autoSubmitPending } from "@/lib/exam/submit";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({ action: z.enum(["publish", "close"]) });

async function loadOwnedExam(id: string) {
  const session = await requireExamTeacher();
  const exam = await prisma.exam.findFirst({
    where: { id, class: { teacherId: session.uid } },
    select: {
      id: true,
      title: true,
      status: true,
      classId: true,
      _count: { select: { questions: true } },
    },
  });
  return exam ? { session, exam } : null;
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest("未知操作，应为 publish 或 close");

    const loaded = await loadOwnedExam(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "考试不存在" }, { status: 404 });
    const { session, exam } = loaded;
    const { action } = parsed.data;

    if (action === "publish") {
      if (exam.status !== "DRAFT") return jsonBadRequest("只有未发布的考试可以发布");
      if (exam._count.questions === 0) return jsonBadRequest("试卷还没有题目");
      await prisma.exam.update({
        where: { id },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });
      await logAudit({
        actorId: session.uid,
        actorName: session.name,
        actorRole: session.role,
        action: "EXAM_PUBLISH",
        summary: `发布考试：${exam.title}`,
        classId: exam.classId,
        detail: { examId: id },
      });
      return NextResponse.json({ ok: true, status: "PUBLISHED" });
    }

    if (exam.status !== "PUBLISHED") return jsonBadRequest("只有进行中的考试可以结束");
    const autoSubmitted = await autoSubmitPending(id);
    await prisma.exam.update({ where: { id }, data: { status: "CLOSED" } });
    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_CLOSE",
      summary: `结束考试：${exam.title}（自动提交 ${autoSubmitted} 份）`,
      classId: exam.classId,
      detail: { examId: id, autoSubmitted },
    });
    return NextResponse.json({ ok: true, status: "CLOSED", autoSubmitted });
  } catch (err) {
    return jsonError(err);
  }
}
