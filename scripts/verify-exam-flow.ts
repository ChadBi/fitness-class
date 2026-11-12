/**
 * 本地浏览器实测：真实 Chrome + 真实登录态，跑完整考试闭环。
 *
 * 覆盖：教师上传资料 → AI 出题 → 审核 → 组卷发布 → 学生答题交卷 →
 *       成绩报告（含 AI 评语）→ 教师班级结果 → ADMIN 只读概览 → 权限边界。
 *
 * 运行前提：npm run dev 已在 3000 端口启动，且 .env 已就位。
 * 用法：npm run verify:exam
 *
 * 会临时写入开发库与 MEDIA_DIR，finally 里全部清理；截图留在 scripts/.shots/。
 */
import fs from "node:fs";
import os from "node:os";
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

const SITE = "http://127.0.0.1:3000";
const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];
const SHOTS = path.join(process.cwd(), "scripts", ".shots");
const TAG = "[浏览器验收-" + Date.now() + "] ";
const MATERIAL_NAME = "browser-check.txt";
const BANK_TITLE = TAG + "题库";
const EXAM_TITLE = TAG + "随堂测验";

const MATERIAL_TEXT = [
  "第一章 体质健康测试基础",
  "肺活量是评价呼吸机能的常用指标，大学组测试中通常以毫升为单位记录。",
  "体重指数 BMI 由体重与身高计算得到，用于评价身体形态，不直接衡量心肺耐力。",
  "50 米跑主要反映速度素质，800 米与 1000 米主要反映耐力素质。",
  "坐位体前屈用于评价柔韧性，测试时不得突然发力前推。",
  "国家学生体质健康标准中，单项得分与权重相乘后累加得到总分。",
].join(NL);

function log(step: string) {
  console.log("  ✓ " + step);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

/** dev 模式下 client component 需要时间水合；水合前点 onClick 按钮会静默失效 */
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

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chrome) throw new Error("找不到系统 Chrome / Edge");
  const { prisma } = await import("../src/lib/db");

  const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "exam-browser-"));
  const materialPath = path.join(tmp, MATERIAL_NAME);
  await fs.promises.writeFile(materialPath, MATERIAL_TEXT, "utf8");

  let examId: string | null = null;
  let bankId: string | null = null;
  let materialId: string | null = null;
  let materialRel: string | null = null;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  const contexts: BrowserContext[] = [];

  try {
    browser = await chromium.launch({
      executablePath: chrome,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
    const makeSession = async () => {
      const ctx = await browser!.newContext({ viewport: { width: 1360, height: 900 }, locale: "zh-CN" });
      contexts.push(ctx);
      const page = await ctx.newPage();
      page.setDefaultTimeout(40000);
      return page;
    };

    /* ── 1. 教师登录 + 权限边界 ── */
    const teacher = await makeSession();
    await login(teacher, "13900000001", "jndx123456", "/teacher");
    log("教师登录成功");
    await shot(teacher, "01-teacher-home.png");

    /* ── 2. 上传资料 ── */
    await open(teacher, SITE + "/teacher/exam");
    await teacher.setInputFiles("#exam-file", materialPath);
    await teacher.getByRole("button", { name: "上传并解析" }).click();
    await teacher.getByText(MATERIAL_NAME, { exact: false }).first().waitFor({ timeout: 90000 });
    await teacher.getByText("解析完成", { exact: false }).waitFor({ timeout: 90000 });
    log("资料上传 + 解析完成");
    await shot(teacher, "02-material-uploaded.png");
    const mat = await prisma.examMaterial.findFirst({
      where: { fileName: MATERIAL_NAME, status: "PARSED" },
      orderBy: { createdAt: "desc" },
      select: { id: true, relPath: true, charCount: true },
    });
    assert(mat && mat.charCount > 50, "资料文本已落库");
    materialId = mat.id;
    materialRel = mat.relPath;

    /* ── 3. 新建题库 ── */
    await open(teacher, SITE + "/teacher/exam/banks");
    await teacher.fill("#bank-title", BANK_TITLE);
    const bankPost = teacher
      .waitForResponse((r) => r.url().includes("/api/exam/banks") && r.request().method() === "POST", { timeout: 20000 })
      .catch(() => null);
    await teacher.getByRole("button", { name: "创建题库" }).click();
    const bankResp = await bankPost;
    assert(bankResp, "创建题库接口未发出请求（页面可能未水合）");
    console.log("  · POST /api/exam/banks ->", bankResp.status());
    try {
      await teacher.waitForURL((url) => url.pathname.startsWith("/teacher/exam/banks/"), { timeout: 30000 });
    } catch (e) {
      const body = (await teacher.locator("body").textContent()) ?? "";
      console.log("  · 创建后 URL:", teacher.url());
      console.log("  · 页面文本:", body.slice(0, 500));
      throw e;
    }
    bankId = teacher.url().split("/").pop()!;
    log("题库创建成功 " + bankId);

    /* ── 4. AI 真实出题 ── */
    await teacher.locator("#count-SINGLE_CHOICE").fill("3");
    await teacher.locator("#count-MULTI_CHOICE").fill("0");
    await teacher.locator("#count-TRUE_FALSE").fill("0");
    await teacher.locator("#count-FILL_BLANK").fill("0");
    await teacher.getByRole("button", { name: "生成题目" }).click();
    await teacher.getByText("道草稿题", { exact: false }).waitFor({ timeout: 180000 });
    const genText = await teacher.getByText("道草稿题", { exact: false }).first().textContent();
    assert(genText && genText.includes("新增"), "AI 出题结果：" + genText);
    log("AI 真实出题：" + genText);
    await shot(teacher, "03-questions-generated.png");

    /* ── 5. 教师审核 ── */
    let reviewed = 0;
    for (let i = 0; i < 5; i++) {
      const btn = teacher.getByRole("button", { name: "审核通过" }).first();
      if ((await btn.count()) === 0) break;
      await btn.click();
      reviewed += 1;
      await teacher.waitForTimeout(700);
    }
    assert(reviewed >= 2, "至少审核通过 2 道题，实际 " + reviewed);
    log("教师审核通过 " + reviewed + " 道题");

    /* ── 6. 组卷 + 发布 ── */
    await open(teacher, SITE + "/teacher/exam/exams");
    await teacher.fill("#exam-title", EXAM_TITLE);
    await teacher.fill("#exam-count", String(Math.min(3, reviewed)));
    await teacher.getByRole("button", { name: "创建考试" }).click();
    await teacher.getByText("组卷成功", { exact: false }).waitFor({ timeout: 60000 });
    const exam = await prisma.exam.findFirst({
      where: { title: EXAM_TITLE },
      select: { id: true, classId: true, status: true, totalPoints: true },
    });
    assert(exam && exam.status === "DRAFT", "考试已创建且未发布");
    examId = exam.id;
    log("组卷成功 " + examId);

    await teacher.getByRole("button", { name: "发布", exact: true }).first().click();
    await teacher.getByRole("button", { name: "结束考试" }).first().waitFor({ timeout: 60000 });
    const published = await prisma.exam.findUnique({ where: { id: examId }, select: { status: true } });
    assert(published?.status === "PUBLISHED", "考试已发布");
    log("考试已发布");
    await shot(teacher, "04-exam-published.png");

    /* ── 7. 学生登录 + 权限边界 ── */
    const cls = await prisma.classGroup.findUnique({ where: { id: exam.classId }, select: { name: true } });
    const student = await prisma.student.findFirst({
      where: { classId: exam.classId, status: "ACTIVE" },
      orderBy: { studentNo: "asc" },
      select: { studentNo: true, name: true },
    });
    assert(student, "考试班级里有在册学生");
    const studentPage = await makeSession();
    await login(studentPage, student.studentNo, student.studentNo.slice(-6), "/me");
    log(`学生登录成功：${student.name}（${cls?.name ?? ""}）`);

    await open(studentPage, SITE + "/teacher/exam");
    await studentPage.waitForTimeout(800);
    const denied = studentPage.url().includes("/403") || (await studentPage.getByText("无权访问", { exact: false }).count()) > 0;
    assert(denied, "学生访问教师页被拒绝");
    log("权限边界：学生访问教师页被拒绝");

    /* ── 8. 学生答题 + 交卷 ── */
    await open(studentPage, SITE + "/me/exam");
    await studentPage.getByText(EXAM_TITLE, { exact: false }).first().waitFor({ timeout: 60000 });
    await studentPage.getByRole("link", { name: /开始考试|继续考试/ }).first().click();
    await studentPage.waitForURL((url) => url.pathname.startsWith("/me/exam/") && !url.pathname.includes("attempts"), { timeout: 60000 });
    await studentPage.getByText("不计时，进入后不限答题时长", { exact: false }).waitFor({ timeout: 60000 });
    const qCount = await studentPage.locator('input[type="radio"]').count();
    assert(qCount > 0, "试卷题目已渲染，radio 数 " + qCount);
    await studentPage.locator('input[type="radio"]').first().click();
    await studentPage.getByText("答案已保存", { exact: false }).waitFor({ timeout: 30000 });
    log("答题页渲染 " + qCount + " 个单选项，答案自动保存成功");
    await shot(studentPage, "05-answer-sheet.png");

    studentPage.on("dialog", (d) => d.accept());
    await studentPage.getByRole("button", { name: "交卷" }).click();
    await studentPage.waitForURL((url) => url.pathname.includes("/me/exam/attempts/"), { timeout: 90000 });
    await studentPage.getByText("逐题解析", { exact: false }).waitFor({ timeout: 120000 });
    await studentPage.getByText("正确答案", { exact: false }).first().waitFor({ timeout: 60000 });
    const reportText = await studentPage.locator("body").textContent();
    assert(reportText && reportText.includes("总体评语与建议"), "报告页含 AI 评语区块");
    log("交卷成功，报告页含分数 / 逐题解析 / AI 评语");
    await shot(studentPage, "06-student-report.png");

    /* ── 9. 教师班级结果 ── */
    await open(teacher, SITE + "/teacher/exam/exams/" + examId);
    await teacher.getByText("学生成绩", { exact: false }).waitFor({ timeout: 60000 });
    await teacher.getByText(student.name, { exact: false }).first().waitFor({ timeout: 60000 });
    log("教师结果页显示该学生成绩");
    await shot(teacher, "07-teacher-results.png");

    /* ── 10. ADMIN 只读 ── */
    const admin = await makeSession();
    await login(admin, "13800000000", "jndx123456", "/admin");
    await open(admin, SITE + "/admin/exam");
    await admin.getByText(EXAM_TITLE, { exact: false }).first().waitFor({ timeout: 60000 });
    log("ADMIN 只读概览可见新考试");
    await shot(admin, "08-admin-overview.png");

    const write = await admin.request.post(SITE + "/api/exam/exams", {
      data: { classId: exam.classId, bankId, title: TAG + "管理员不允许", count: 1 },
    });
    assert(write.status() === 403 || write.status() === 400, "ADMIN 写操作被拒绝，实际 " + write.status());
    log("权限边界：ADMIN 写操作被拒绝（HTTP " + write.status() + "）");

    console.log(
      NL + "PASS  本地浏览器实测全链路通过：登录 / 上传解析 / AI 出题 / 审核 / 组卷发布 / 答题交卷 / 报告 / 班级结果 / ADMIN 只读 / 权限边界"
    );
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    // 清理临时数据（答卷与快照由 Exam 级联删除）
    try {
      const { prisma } = await import("../src/lib/db");
      if (examId) await prisma.exam.delete({ where: { id: examId } }).catch(() => {});
      if (bankId) await prisma.questionBank.delete({ where: { id: bankId } }).catch(() => {});
      if (materialId) await prisma.examMaterial.delete({ where: { id: materialId } }).catch(() => {});
      if (materialRel) {
        await fs.promises.unlink(path.join(process.cwd(), "media", materialRel)).catch(() => {});
      }
      await prisma.$disconnect();
    } catch {
      /* 清理失败不掩盖主结果 */
    }
    await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
