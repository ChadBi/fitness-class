/**
 * 单个资料：分片写入 / 完成并解析 / 重新解析 / 删除。
 *
 * v2：解析成功后立即删除原始文件，只把**全文**写进 ExamMaterial.textContent，
 * 之后 AI 出题直接读文本，不再解析。解析失败时保留原件，供教师重试解析。
 *
 * 分片每片 ≤8MB（nginx 12M 上限），先追加到 <id>.part，complete 时校验大小与
 * 文件头再 rename 成正式文件。本路由从 middleware matcher 排除，鉴权在 handler 内完成。
 */
import fs from "node:fs";
import { NextResponse } from "next/server";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { requireExamTeacher } from "@/lib/exam/access";
import { parseMaterial, validateMaterialHead, type ParsedMaterial } from "@/lib/exam/parse";
import { isMaterialId, materialExtOf } from "@/lib/exam/types";
import { indexKbDocument } from "@/lib/kb";
import { prisma } from "@/lib/db";
import {
  MAX_CHUNK_BYTES,
  MIN_FREE_BYTES,
  ensureDir,
  examMaterialPath,
  examMaterialsDir,
  examPartPath,
  fileSize,
  freeBytes,
  readHead,
  removeFile,
  resolveMediaPath,
} from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 单进程部署，进程内锁足够；并发写同一个 .part 会把文件写乱 */
const busy = new Set<string>();

function notFound() {
  return NextResponse.json({ ok: false, error: "资料不存在" }, { status: 404 });
}

async function loadOwned(id: string) {
  const session = await requireExamTeacher();
  if (!isMaterialId(id)) return null;
  const material = await prisma.kbDocument.findFirst({
    where:
      session.role === "ADMIN"
        ? { id }
        : { id, ownerId: session.uid, scope: "TEACHER_PRIVATE" },
    select: {
      id: true,
      fileName: true,
      sizeBytes: true,
      relPath: true,
      status: true,
    },
  });
  return material ? { session, material } : null;
}

/** 解析并落库；成功即删原件并同步切块向量化，失败保留原件供重试 */
async function finalize(
  material: { id: string; fileName: string; relPath: string | null },
  originalAbs: string,
  ext: NonNullable<ReturnType<typeof materialExtOf>>,
  actor: { uid: string; name: string; role: string },
  action: string
) {
  let parsed: ParsedMaterial | null = null;
  let parseError: string | null = null;
  try {
    parsed = await parseMaterial(originalAbs, ext);
  } catch (e) {
    parseError = e instanceof Error ? e.message.slice(0, 300) : "解析失败";
  }

  if (parsed) {
    // 仅清理分片暂存文件，保留源文件供共享知识库在线预览与下载
    await removeFile(examPartPath(material.id));
  }

  const updated = await prisma.kbDocument.update({
    where: { id: material.id },
    data: {
      status: parsed ? "PARSED" : "FAILED",
      textContent: parsed?.text ?? null,
      charCount: parsed?.charCount ?? 0,
      parseError,
      relPath: material.relPath,
    },
    select: {
      id: true,
      fileName: true,
      status: true,
      charCount: true,
      parseError: true,
    },
  });

  if (parsed) {
    await indexKbDocument(material.id);
  }

  await logAudit({
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    summary: `${action === "EXAM_MATERIAL_UPLOAD" ? "上传" : "重新解析"}考试资料：${material.fileName}`,
    detail: { materialId: material.id, charCount: parsed?.charCount ?? 0, parseError },
  });

  return NextResponse.json({ ok: true, material: updated });
}

/* ─────────────────────────── PUT 分片 ─────────────────────────── */

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { material } = loaded;
    if (material.status !== "UPLOADING") return jsonBadRequest("该资料已完成上传");

    const offsetRaw = new URL(req.url).searchParams.get("offset") ?? "";
    if (!/^\d{1,10}$/.test(offsetRaw)) return jsonBadRequest("缺少或非法的 offset 参数");
    const offset = Number(offsetRaw);
    if (offset >= material.sizeBytes) {
      return NextResponse.json({ ok: false, error: "偏移超过文件大小" }, { status: 413 });
    }

    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared)) {
      if (declared > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB" }, { status: 413 });
      }
      if (offset + declared > material.sizeBytes) {
        return NextResponse.json({ ok: false, error: "分片超出声明的文件大小" }, { status: 413 });
      }
    }

    if (busy.has(id)) {
      const received = (await fileSize(examPartPath(id))) ?? 0;
      return NextResponse.json(
        { ok: false, error: "该资料正在上传，请稍后再试", received },
        { status: 409 }
      );
    }
    busy.add(id);
    try {
      await ensureDir(examMaterialsDir());
      if ((await freeBytes()) < MIN_FREE_BYTES) {
        return NextResponse.json({ ok: false, error: "服务器磁盘空间不足" }, { status: 507 });
      }

      const part = examPartPath(id);
      const current = (await fileSize(part)) ?? 0;
      if (current !== offset) {
        return NextResponse.json(
          { ok: false, error: "分片偏移不符，请从 received 处续传", received: current },
          { status: 409 }
        );
      }

      const data = Buffer.from(await req.arrayBuffer());
      if (data.length > MAX_CHUNK_BYTES) {
        return NextResponse.json({ ok: false, error: "单个分片不能超过 8MB", received: current }, { status: 413 });
      }
      if (offset + data.length > material.sizeBytes) {
        return NextResponse.json({ ok: false, error: "分片超出声明的文件大小", received: current }, { status: 413 });
      }

      if (offset === 0) await fs.promises.writeFile(part, data);
      else await fs.promises.appendFile(part, data);

      return NextResponse.json({ ok: true, received: offset + data.length });
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────── POST complete / retry ─────────────────── */

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const action = new URL(req.url).searchParams.get("action");
    if (action !== "complete" && action !== "retry") {
      return jsonBadRequest("未知操作，应为 ?action=complete 或 ?action=retry");
    }
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { session, material } = loaded;

    if (action === "retry" && material.status !== "FAILED") {
      return jsonBadRequest("只有解析失败的资料可以重新解析");
    }
    if (action === "complete" && material.status !== "UPLOADING") {
      return jsonBadRequest("该资料已完成上传");
    }

    const ext = materialExtOf(material.fileName);
    if (!ext) return jsonBadRequest("资料类型不合法");

    if (busy.has(id)) {
      return NextResponse.json({ ok: false, error: "该资料正在处理，请稍后再试" }, { status: 409 });
    }
    busy.add(id);
    try {
      let originalAbs: string;

      if (action === "complete") {
        const part = examPartPath(id);
        const received = (await fileSize(part)) ?? 0;
        if (received !== material.sizeBytes) {
          return NextResponse.json(
            { ok: false, error: `已收 ${received} 字节，与声明的 ${material.sizeBytes} 字节不符`, received },
            { status: 409 }
          );
        }
        if (!validateMaterialHead(await readHead(part), ext)) {
          await removeFile(part);
          await prisma.kbDocument.update({
            where: { id },
            data: { status: "FAILED", parseError: "文件头与扩展名不符", relPath: null },
          });
          return jsonBadRequest("文件内容与扩展名不符");
        }
        await ensureDir(examMaterialsDir());
        originalAbs = examMaterialPath(id, ext);
        await fs.promises.rename(part, originalAbs);
      } else {
        if (!material.relPath) return jsonBadRequest("原始文件已不存在，请重新上传资料");
        originalAbs = resolveMediaPath(material.relPath);
        if ((await fileSize(originalAbs)) === null) {
          return jsonBadRequest("原始文件已丢失，请重新上传资料");
        }
      }

      return await finalize(
        { id, fileName: material.fileName, relPath: material.relPath },
        originalAbs,
        ext,
        session,
        action === "retry" ? "EXAM_MATERIAL_REPARSE" : "EXAM_MATERIAL_UPLOAD"
      );
    } finally {
      busy.delete(id);
    }
  } catch (err) {
    return jsonError(err);
  }
}

/* ─────────────────────────── DELETE ─────────────────────────── */

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const loaded = await loadOwned(id);
    if (!loaded) return notFound();
    const { session, material } = loaded;

    // PARSED 资料的原件已删，relPath 为 null；FAILED 资料可能还有原件
    if (material.relPath) await removeFile(resolveMediaPath(material.relPath));
    await removeFile(examPartPath(id));
    await prisma.kbDocument.delete({ where: { id } });

    await logAudit({
      actorId: session.uid,
      actorName: session.name,
      actorRole: session.role,
      action: "EXAM_MATERIAL_DELETE",
      summary: `删除考试资料：${material.fileName}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(err);
  }
}
