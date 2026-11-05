/**
 * Route Handler 的统一错误出口。
 *
 * 项目里原本没有 API 错误约定（只有页面用的 redirect 错误码），
 * 这里补一个最小实现：鉴权错误转 401/403，其余一律 500 且不把堆栈暴露给前端。
 */

import { NextResponse } from "next/server";
import { ForbiddenError, UnauthorizedError } from "./auth/guards";

export function jsonError(err: unknown): NextResponse {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ ok: false, error: "未登录或登录已失效" }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 403 });
  }

  console.error("[aerobics api]", err);
  return NextResponse.json({ ok: false, error: "服务器内部错误" }, { status: 500 });
}

export function jsonBadRequest(message: string): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}
