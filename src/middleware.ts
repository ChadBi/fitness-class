import { NextResponse, type NextRequest } from "next/server";

/**
 * 把当前路径注入请求头，供服务端组件判断「现在在哪一页」。
 * App Router 的服务端组件没有直接读取 pathname 的 API，
 * 强制改密这类「除了某页哪都不许去」的逻辑需要它。
 */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // 静态资源和字体不走中间件，省开销。
  // pose 是 MediaPipe 的 wasm/模型（约 40MB），每个请求都过中间件毫无意义。
  // 示范视频接口也排除：中间件会把请求体截在 10MB，分片上传与 Range 读取都不需要它。
  // 考试资料与共享知识库分片同样要绕开 10MB 截断；鉴权在 Route Handler 内完成，不依赖中间件。
  matcher: [
    "/((?!_next/static|_next/image|fonts|favicon.ico|pose|api/aerobics/routines/[^/]+/video|api/exam/materials/[^/]+|api/kb/documents/[^/]+).*)",
  ],
};
