/**
 * 受鉴权保护的知识库源文件流读取/下载接口：
 *  - 严格校验角色可见范围（ADMIN 仅限 PUBLIC；TEACHER 可读 PUBLIC + 自有私有；STUDENT 仅限本班已授权）
 *  - ?download=1 返回 attachment 下载头；默认 inline 供 PDF iframe 内联预览
 */
import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-error";
import { loadReadableDoc } from "@/lib/kb/access";
import { isKbId } from "@/lib/kb/types";
import { fileSize, resolveMediaPath } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function safeMime(mime: string): string {
  const clean = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!clean || clean === "text/html" || clean === "image/svg+xml") {
    return "application/octet-stream";
  }
  return clean;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isKbId(id)) {
      return NextResponse.json({ ok: false, error: "文档不存在或无权限" }, { status: 404 });
    }

    const loaded = await loadReadableDoc(id);
    if (!loaded) {
      return NextResponse.json({ ok: false, error: "文档不存在或无权限" }, { status: 404 });
    }
    const { doc } = loaded;
    if (!doc.relPath) {
      return NextResponse.json({ ok: false, error: "源文件未保留（旧版仅留存解析文本）" }, { status: 404 });
    }

    const abs = resolveMediaPath(doc.relPath);
    if ((await fileSize(abs)) === null) {
      return NextResponse.json({ ok: false, error: "源文件已在磁盘中丢失" }, { status: 404 });
    }

    const buf = await fs.readFile(abs);
    const download = new URL(req.url).searchParams.get("download") === "1";
    const dispositionType = download ? "attachment" : "inline";
    const encodedName = encodeURIComponent(doc.fileName);

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": `${safeMime(doc.mime)}; charset=utf-8`,
        "Content-Length": String(buf.byteLength),
        "Content-Disposition": `${dispositionType}; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
