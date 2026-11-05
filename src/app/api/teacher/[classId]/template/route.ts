import { prisma } from "@/lib/db";
import { assertTeacher } from "@/lib/auth/guards";
import { buildScoreTemplate, buildStudentTemplate } from "@/lib/excel/template";

export const runtime = "nodejs";

/**
 * GET /api/teacher/[classId]/template?type=students|scores&batch=<batchId>
 * 下载导入模板（xlsx）
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ classId: string }> }
) {
  const { classId } = await ctx.params;

  try {
    await assertTeacher(classId);
  } catch {
    return new Response("无权访问", { status: 403 });
  }

  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { name: true },
  });
  if (!cls) return new Response("班级不存在", { status: 404 });

  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "students";

  let buffer: Buffer;
  let filename: string;

  if (type === "scores") {
    const batchId = url.searchParams.get("batch") ?? "";
    const batch = await prisma.batch.findFirst({
      where: { id: batchId, classId },
      select: { name: true },
    });
    if (!batch) return new Response("批次不存在", { status: 404 });

    const sample = await prisma.student.findMany({
      where: { classId, status: "ACTIVE" },
      orderBy: { studentNo: "asc" },
      take: 20,
      select: { studentNo: true, name: true, gender: true },
    });

    buffer = await buildScoreTemplate(cls.name, batch.name, sample);
    filename = `成绩导入模板-${cls.name}-${batch.name}.xlsx`;
  } else {
    buffer = await buildStudentTemplate(cls.name);
    filename = `学生名单模板-${cls.name}.xlsx`;
  }

  const encoded = encodeURIComponent(filename);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="template.xlsx"; filename*=UTF-8''${encoded}`,
      "Cache-Control": "no-store",
    },
  });
}
