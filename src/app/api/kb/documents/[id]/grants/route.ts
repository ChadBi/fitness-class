/**
 * 教师私有文档 ↔ 班级授权：TEACHER 仅能授权本人文档给本人班级；
 * ADMIN 可管理任意教师文档并授权给全校班级。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { assertUser, ForbiddenError } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  classIds: z.array(z.string().trim().min(1)).max(50),
});

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const session = await assertUser();
    if (session.role !== "TEACHER" && session.role !== "ADMIN") {
      throw new ForbiddenError("仅教师或管理员可配置班级文档授权");
    }

    const { id } = await ctx.params;
    const doc = await prisma.kbDocument.findFirst({
      where:
        session.role === "ADMIN"
          ? { id, scope: "TEACHER_PRIVATE" }
          : { id, scope: "TEACHER_PRIVATE", ownerId: session.uid },
      select: { id: true, fileName: true },
    });
    if (!doc) return NextResponse.json({ ok: false, error: "文档不存在" }, { status: 404 });

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const classIds = [...new Set(parsed.data.classIds)];
    if (classIds.length > 0) {
      const ownedClasses = await prisma.classGroup.findMany({
        where: {
          id: { in: classIds },
          ...(session.role === "ADMIN" ? {} : { teacherId: session.uid }),
        },
        select: { id: true },
      });
      if (ownedClasses.length !== classIds.length) {
        throw new ForbiddenError(
          session.role === "ADMIN" ? "部分班级不存在" : "只能授权给你自己带的班级"
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.kbClassGrant.deleteMany({ where: { documentId: id } });
      if (classIds.length > 0) {
        await tx.kbClassGrant.createMany({
          data: classIds.map((classId) => ({ documentId: id, classId })),
        });
      }
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "KB_CLASS_GRANT",
      summary: `设置知识库文档班级授权：${doc.fileName}（${classIds.length} 个班）`,
      detail: { documentId: id, classIds },
    });

    return NextResponse.json({ ok: true, grantedCount: classIds.length });
  } catch (err) {
    return jsonError(err);
  }
}
