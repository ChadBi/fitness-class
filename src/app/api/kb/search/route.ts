/** 共享知识库检索调试与查询接口（严格按当前会话角色隔离范围）。 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { assertUser } from "@/lib/auth/guards";
import { searchKnowledge } from "@/lib/kb/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  query: z.string().trim().min(1, "请输入检索内容").max(500),
  limit: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: Request) {
  try {
    const session = await assertUser();
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = querySchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");

    const hits = await searchKnowledge(session, parsed.data.query, {
      limit: parsed.data.limit ?? 6,
    });
    return NextResponse.json({ ok: true, hits });
  } catch (err) {
    return jsonError(err);
  }
}
