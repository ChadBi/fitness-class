/**
 * 教师题库：创建 / 列表。
 *
 * 题库归 teacherId 所有；classId、materialId 只是归档线索，不参与权限判断。
 * 因此同一份资料、同一个题库可以发布到这位教师的任意班级，但别的教师看不到。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { requireExamTeacher } from "@/lib/exam/access";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().trim().min(1, "请填写题库名称").max(100),
  materialId: z.string().trim().min(1).optional(),
  classId: z.string().trim().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    const { title, materialId, classId } = parsed.data;

    // 填了班级就校验归属；资源边界仍然是 teacherId
    const session = await requireExamTeacher(classId);
    if (materialId) {
      const own = await prisma.examMaterial.findFirst({
        where: { id: materialId, teacherId: session.uid },
        select: { id: true },
      });
      if (!own) return jsonBadRequest("关联资料不存在");
    }

    const bank = await prisma.questionBank.create({
      data: {
        title,
        teacherId: session.uid,
        classId: classId ?? null,
        materialId: materialId ?? null,
        source: "AI",
      },
      select: { id: true, title: true, createdAt: true },
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_BANK_CREATE",
      summary: `新建题库：${title}`,
      classId: classId ?? null,
      detail: { bankId: bank.id, materialId: materialId ?? null },
    });

    return NextResponse.json({ ok: true, bank });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET() {
  try {
    const session = await requireExamTeacher();
    const banks = await prisma.questionBank.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        title: true,
        classId: true,
        materialId: true,
        createdAt: true,
        _count: { select: { questions: true } },
      },
    });
    return NextResponse.json({ ok: true, banks });
  } catch (err) {
    return jsonError(err);
  }
}
