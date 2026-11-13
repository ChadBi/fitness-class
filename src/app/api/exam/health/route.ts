/**
 * AI 线路自检：仅管理员可用（AI 配置与密钥信息统一收归 /admin/settings）。
 *
 * 复用现有 aiConfig() + pingAI()，不重复实现模型调用。
 * 密钥只回显掩码，不返回 BASE_URL、不返回完整 key。
 */
import { NextResponse } from "next/server";
import { aiConfig, pingAI } from "@/lib/ai/client";
import { jsonError } from "@/lib/api-error";
import { assertAdmin } from "@/lib/auth/guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await assertAdmin();
    const cfg = aiConfig();
    const ping = cfg.enabled
      ? await pingAI()
      : { ok: false, message: "未配置 DEEPSEEK_API_KEY", ms: 0 };

    return NextResponse.json(
      {
        ok: true,
        ai: {
          enabled: cfg.enabled,
          model: cfg.model,
          reasoning: cfg.reasoning,
          keyHint: cfg.keyHint,
        },
        ping,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return jsonError(err);
  }
}
