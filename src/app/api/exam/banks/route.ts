/**
 * 教师题库：创建空题库 / 列表。
 *
 * v2：创建时只填名称，不关联资料；进题库详情后再多选关联。
 * 资源边界只有 teacherId，班级只出现在发布考试那一步。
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
    const { title } = parsed.data;

    const session = await requireExamTeacher();
    const bank = await prisma.questionBank.create({
      data: { title, teacherId: session.uid, source: "AI" },
      select: { id: true, title: true, createdAt: true },
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_BANK_CREATE",
      summary: `新建题库：${title}`,
      detail: { bankId: bank.id },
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
      where: session.role === "ADMIN" ? {} : { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        createdAt: true,
        _count: { select: { materials: true, questions: true } },
      },
    });
    return NextResponse.json({ ok: true, banks });
  } catch (err) {
    return jsonError(err);
  }
}
