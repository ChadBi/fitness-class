/**
 * 教师资料：创建上传任务 / 列出自己名下的资料。
 *
 * 资源边界是 teacherId：这里不做任何跨教师查询，ADMIN 与学生也进不来。
 * 创建时只登记元信息，真正的分片写入在 [id]/route.ts。
 */
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { requireExamTeacher } from "@/lib/exam/access";
import { MAX_MATERIAL_BYTES, MIME_BY_EXT, materialExtOf } from "@/lib/exam/types";
import { prisma } from "@/lib/db";
import { examMaterialRelPath, examPartPath, removeFile } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  size: z.number().int().positive().max(MAX_MATERIAL_BYTES, "单个资料不能超过 50MB"),
  /** 只作归档，不参与权限判断；留空表示教师私有、之后可发布到任意班级 */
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
    if (!parsed.success) {
      return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    }
    const { fileName, size, classId } = parsed.data;

    const ext = materialExtOf(fileName);
    if (!ext) return jsonBadRequest("只支持 PDF / DOCX / TXT / MD / XLSX");

    // 填了班级就顺便校验确实是自己带的班
    const session = await requireExamTeacher(classId);
    const id = crypto.randomBytes(16).toString("hex");
    const relPath = examMaterialRelPath(id, ext);

    // 32 位随机 id 撞库概率极低，仍清一下同名残留分片
    await removeFile(examPartPath(id));

    const material = await prisma.examMaterial.create({
      data: {
        id,
        teacherId: session.uid,
        classId: classId ?? null,
        fileName,
        mime: MIME_BY_EXT[ext],
        sizeBytes: size,
        relPath,
        status: "UPLOADING",
      },
      select: {
        id: true,
        fileName: true,
        mime: true,
        sizeBytes: true,
        status: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ ok: true, id, ext, material });
  } catch (err) {
    return jsonError(err);
  }
}

export async function GET() {
  try {
    const session = await requireExamTeacher();
    // 不返回 textContent：可能十几万字，列表页用不到
    const items = await prisma.examMaterial.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        fileName: true,
        mime: true,
        sizeBytes: true,
        charCount: true,
        status: true,
        parseError: true,
        classId: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return jsonError(err);
  }
}
