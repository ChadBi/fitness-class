/**
 * 浏览器实测：三端设置页全屏 + AI 配置仅管理员可见。
 *
 * 运行前提：npm run dev 已在 3000 端口启动，且 .env 已就位。
 * 用法：npm run verify:settings
 * 截图留在 scripts/.shots/，不写入任何业务数据。
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";

const NL = String.fromCharCode(10);
for (const line of fs.readFileSync(".env", "utf8").split(NL)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const eq = t.indexOf("=");
  if (eq < 1) continue;
  const key = t.slice(0, eq).trim();
  const value = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  if (key && !process.env[key]) process.env[key] = value;
}

/** 默认本地 dev；也可指向已部署站点做线上复核，例如 VERIFY_SITE=https://tice.chaina1.com */
const SITE = process.env.VERIFY_SITE || "http://127.0.0.1:3000";
const SHOT_PREFIX = process.env.VERIFY_SHOT_PREFIX || "";
/** 线上复核时本机库与生产库不互通：直接给学号，或跳过学生登录 */
const SKIP_STUDENT = process.env.VERIFY_SKIP_STUDENT === "1";
const STUDENT_NO = process.env.VERIFY_STUDENT_NO || "";
const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];
const SHOTS = path.join(process.cwd(), "scripts", ".shots");

function log(step: string) {
  console.log("  OK " + step);
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function open(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
}

async function login(page: Page, account: string, password: string, home: string) {
  await page.goto(SITE + "/login", { waitUntil: "domcontentloaded" });
  await page.fill('input[name="loginName"]', account);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => url.pathname.startsWith(home), { timeout: 60000 });
}

/** 主内容根容器应铺满 main 去掉左右 padding 后的可用宽度 */
async function fullWidthRatio(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return 0;
    const root = main.firstElementChild as HTMLElement | null;
    if (!root) return 0;
    const cs = getComputedStyle(main);
    const available =
      main.clientWidth - parseFloat(cs.paddingLeft || "0") - parseFloat(cs.paddingRight || "0");
    return available > 0 ? root.getBoundingClientRect().width / available : 0;
  });
}

async function checkPage(
  page: Page,
  opts: { url: string; shot: string; label: string; aiVisible: boolean; denyPhrases: string[] }
) {
  await open(page, opts.url);
  const ratio = await fullWidthRatio(page);
  assert(ratio >= 0.9, `${opts.label} 内容未铺满（占比 ${ratio.toFixed(2)}）`);
  await page.screenshot({ path: path.join(SHOTS, SHOT_PREFIX + opts.shot), fullPage: true });

  const body = await page.locator("body").innerText();
  for (const phrase of opts.denyPhrases) {
    assert(!body.includes(phrase), `${opts.label} 仍出现「${phrase}」`);
  }
  if (opts.aiVisible) {
    assert(body.includes("AI 与模型配置"), `${opts.label} 缺少 AI 配置区`);
    assert(body.includes("DEEPSEEK_API_KEY"), `${opts.label} 缺少密钥说明`);
    assert(body.includes("测试连接"), `${opts.label} 缺少测试连接`);
  }
  log(`${opts.label}：全屏 ${(ratio * 100).toFixed(0)}%，AI 配置${opts.aiVisible ? "可见" : "不可见"}`);
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  assert(chrome, "找不到系统 Chrome / Edge");
  const { prisma } = await import("../src/lib/db");

  let student: { studentNo: string } | null = null;
  if (STUDENT_NO) {
    student = { studentNo: STUDENT_NO };
  } else if (!SKIP_STUDENT) {
    student = await prisma.student.findFirst({
      where: { status: "ACTIVE" },
      orderBy: { studentNo: "asc" },
      select: { studentNo: true },
    });
    assert(student, "库里没有在册学生");
  }

  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const contexts: BrowserContext[] = [];
  try {
    const makeSession = async () => {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: "zh-CN" });
      contexts.push(ctx);
      const page = await ctx.newPage();
      page.setDefaultTimeout(40000);
      return page;
    };

    /* 教师：设置页全屏、无 AI；考试页也无自检按钮 */
    const teacher = await makeSession();
    await login(teacher, "13900000001", "jndx123456", "/teacher");
    await checkPage(teacher, {
      url: SITE + "/teacher/settings",
      shot: "10-teacher-settings-full.png",
      label: "教师设置",
      aiVisible: false,
      denyPhrases: ["AI 与模型配置", "DEEPSEEK_API_KEY", "测试连接", "AI 训练建议"],
    });
    await open(teacher, SITE + "/teacher/exam");
    assert(
      (await teacher.getByRole("button", { name: "测试 AI 连接" }).count()) === 0,
      "教师考试页仍保留「测试 AI 连接」按钮"
    );
    const examRatio = await fullWidthRatio(teacher);
    assert(examRatio >= 0.9, `教师考试页未铺满（占比 ${examRatio.toFixed(2)}）`);
    await teacher.screenshot({ path: path.join(SHOTS, SHOT_PREFIX + "11-teacher-exam-full.png"), fullPage: true });
    log(`教师考试页：全屏 ${(examRatio * 100).toFixed(0)}%，AI 自检按钮已移除`);

    /* 学生：设置页全屏、无 AI（线上复核跳过，避免跨库取学号） */
    if (student) {
      const studentPage = await makeSession();
      await login(studentPage, student.studentNo, student.studentNo.slice(-6), "/me");
      await checkPage(studentPage, {
        url: SITE + "/me/settings",
        shot: "12-student-settings-full.png",
        label: "学生设置",
        aiVisible: false,
        denyPhrases: ["AI 与模型配置", "DEEPSEEK_API_KEY", "测试连接"],
      });
    }

    /* 管理员：系统设置可见 AI 配置 */
    const admin = await makeSession();
    await login(admin, "13800000000", "jndx123456", "/admin");
    await checkPage(admin, {
      url: SITE + "/admin/settings",
      shot: "13-admin-settings-full.png",
      label: "管理员设置",
      aiVisible: true,
      denyPhrases: [],
    });

    /* 权限边界 */
    await open(teacher, SITE + "/admin/settings");
    assert(teacher.url().includes("/403"), "教师访问 /admin/settings 未被拒绝");
    log("权限边界：教师访问管理员设置页被拒");

    const teacherApi = await teacher.evaluate(() => fetch("/api/exam/health").then((r) => r.status));
    assert(teacherApi === 403, `教师调用 AI 自检接口应 403，实际 ${teacherApi}`);
    const adminApi = await admin.evaluate(() => fetch("/api/exam/health").then((r) => r.status));
    assert(adminApi === 200, `管理员调用 AI 自检接口应 200，实际 ${adminApi}`);
    log(`权限边界：AI 自检接口 教师 ${teacherApi} / 管理员 ${adminApi}`);

    console.log("PASS  三端设置页全屏 + AI 配置仅管理员可见");
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
