/** 题库 ↔ 资料关联：列出可选资料 / 一次性保存关联。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { loadOwnedBank } from "@/lib/exam/access";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const putSchema = z.object({
  materialIds: z.array(z.string().trim().min(1)).max(50),
});

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const { session } = loaded;

    const [all, links] = await Promise.all([
      prisma.kbDocument.findMany({
        where: {
          status: "PARSED",
          ...(session.role === "ADMIN"
            ? {}
            : {
                OR: [
                  { ownerId: session.uid, scope: "TEACHER_PRIVATE" as const },
                  { scope: "PUBLIC" as const },
                ],
              }),
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, fileName: true, charCount: true, createdAt: true },
      }),
      prisma.questionBankMaterial.findMany({
        where: { bankId: id },
        select: { materialId: true },
      }),
    ]);
    const linked = new Set(links.map((l) => l.materialId));

    return NextResponse.json({
      ok: true,
      materials: all.map((m) => ({
        id: m.id,
        fileName: m.fileName,
        charCount: m.charCount,
        linked: linked.has(m.id),
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwnedBank(id);
    if (!loaded) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const { session, bank } = loaded;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = putSchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const ids = Array.from(new Set(parsed.data.materialIds));
    const owned = ids.length
      ? await prisma.kbDocument.findMany({
          where: {
            id: { in: ids },
            status: "PARSED",
            ...(session.role === "ADMIN"
              ? {}
              : {
                  OR: [
                    { ownerId: session.uid, scope: "TEACHER_PRIVATE" as const },
                    { scope: "PUBLIC" as const },
                  ],
                }),
          },
          select: { id: true },
        })
      : [];
    if (owned.length !== ids.length) return jsonBadRequest("有关联资料不存在或尚未解析成功");

    await prisma.$transaction(async (tx) => {
      await tx.questionBankMaterial.deleteMany({ where: { bankId: id } });
      if (owned.length) {
        await tx.questionBankMaterial.createMany({
          data: owned.map((m) => ({ bankId: id, materialId: m.id })),
        });
      }
    });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_BANK_MATERIALS",
      summary: `调整题库资料：${bank.title}（${owned.length} 份）`,
      detail: { bankId: id, materialIds: owned.map((m) => m.id) },
    });

    return NextResponse.json({ ok: true, linked: owned.length });
  } catch (err) {
    return jsonError(err);
  }
}
