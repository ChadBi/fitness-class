import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/**
 * 健康探针
 *
 * 给外部定时检查用：能连上数据库就算健康，连不上返回 503。
 * 不返回任何业务数据，也不暴露版本号、连接串等信息。
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let db = false;
  let error: string | undefined;

  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch (e) {
    const detail = e instanceof Error ? e.message.slice(0, 120) : "unknown";
    console.error("[health] 数据库不可用：", detail);
    error = "database_unavailable";
  }

  return NextResponse.json(
    {
      ok: db,
      db,
      latencyMs: Date.now() - started,
      time: new Date().toISOString(),
      ...(error ? { error } : {}),
    },
    { status: db ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
