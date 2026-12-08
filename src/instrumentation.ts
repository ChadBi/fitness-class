/**
 * 服务启动钩子（Next.js instrumentation）
 *
 * 开发模式有两笔一次性开销会落到「用户第一次点页面」头上：
 *   1. Prisma 查询引擎初始化 —— 实测 2–5 秒
 *   2. 路由首次编译 —— 每个页面 0.4–1.4 秒
 *
 * 这两笔都挪到进程启动后后台做完，页面第一次点击就是热的。
 * 生产环境只做数据库预热（首次请求也别冷启动）。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // 不能 await：register 结束前服务还没开始监听，
  // 预热里发 HTTP 请求会等不到响应而死锁。
  void bootstrap();
}

async function bootstrap() {
  await warmDatabase();

  if (process.env.NODE_ENV === "production") return;
  if (process.env.DEV_PRECOMPILE === "0") return;

  await precompileRoutes();
}

async function warmDatabase() {
  const t0 = Date.now();
  try {
    const { prisma } = await import("@/lib/db");
    await prisma.$queryRaw`SELECT 1`;
    if (process.env.NODE_ENV !== "production") {
      console.log(`[warmup] 数据库连接就绪（${Date.now() - t0}ms）`);
    }
  } catch (e) {
    console.warn(
      `[warmup] 数据库预热失败（不影响启动）：${e instanceof Error ? e.message : String(e)}`
    );
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 开发模式预编译路由。
 *
 * 做法是启动后把每个页面请求一次，让 Next 提前编译。
 * 未登录时这些请求会被守卫重定向到 /login，但编译在守卫之前就发生了，
 * 所以拿不到数据也不影响效果。
 */
async function precompileRoutes() {
  const port = process.env.DEV_PORT ?? process.env.PORT ?? "3000";
  const base = `http://127.0.0.1:${port}`;

  // 等服务真正开始监听
  let up = false;
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(`${base}/login`, { redirect: "manual" });
      up = true;
      break;
    } catch {
      await sleep(500);
    }
  }
  if (!up) return;

  const paths = [
    "/login",
    "/teacher",
    "/teacher/exam",
    "/teacher/kb",
    "/teacher/agent",
    "/teacher/aerobics",
    "/teacher/settings",
    "/me",
    "/me/advice",
    "/me/exam",
    "/me/agent",
    "/me/aerobics",
    "/admin",
    "/admin/teachers",
    "/admin/demo",
    "/admin/exam",
    "/admin/kb",
    "/admin/agent",
  ];

  // 动态路由需要真实 id，从库里取一个即可（没有数据就跳过）
  try {
    const { prisma } = await import("@/lib/db");
    const cls = await prisma.classGroup.findFirst({
      select: { id: true, students: { select: { id: true }, take: 1 } },
    });
    if (cls) {
      paths.push(
        `/teacher/${cls.id}`,
        `/teacher/${cls.id}/entry`,
        `/teacher/${cls.id}/import`
      );
      const sid = cls.students[0]?.id;
      if (sid) paths.push(`/teacher/${cls.id}/student/${sid}`);
    }
  } catch {
    /* 取不到就只预编译静态路由 */
  }

  const t0 = Date.now();
  for (const p of paths) {
    try {
      await fetch(base + p, { redirect: "manual" });
    } catch {
      /* 单个路由失败不影响其他 */
    }
  }

  console.log(`[warmup] 已预编译 ${paths.length} 个路由（${Date.now() - t0}ms）`);
}
