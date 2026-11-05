/**
 * 教师端录制页冒烟检查（真浏览器 + 真线上站点）。
 *
 * 验的是「按钮逻辑」这条链路：
 *   打开摄像头 → 摄像头出图 → 右侧从「打开摄像头」变成「开始录制」
 *   → 模型就绪后按钮可用 → 点开始 → 3-2-1 倒计时 → 进入录制
 *
 * 用 --use-fake-device-for-media-stream 给一个合成摄像头，
 * 所以不会有真人，但足以验证状态机是否真的在推进。
 *
 * 运行：
 *   AUTH_SECRET=xxx npx tsx scripts/verify-record-page.ts --uid <User.id> --name 冒烟
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { chromium } from "playwright-core";

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const SITE = arg("site", "https://tice.chaina1.com").replace(/\/+$/, "");
const UID = arg("uid", "");
const NAME = arg("name", "录制检查");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

function mintToken(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid: UID, role: "TEACHER", name: NAME, iat: now, exp: now + 1800 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要环境变量 AUTH_SECRET");
  if (!UID) throw new Error("需要 --uid");

  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["camera"] });
  await ctx.addCookies([
    {
      name: "fc_session",
      value: mintToken(secret),
      domain: new URL(SITE).hostname,
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    },
  ]);

  const page = await ctx.newPage();
  const logs: string[] = [];
  page.on("console", (m) => logs.push(m.text()));
  page.on("pageerror", (e) => logs.push(`PAGEERROR ${e.message}`));

  const steps: Array<{ name: string; ok: boolean; note: string }> = [];
  const text = async () => (await page.locator("body").innerText().catch(() => "")).replace(/\n{2,}/g, "\n");

  try {
    const res = await page.goto(`${SITE}/teacher/aerobics/record`, { waitUntil: "networkidle" });
    console.log(`录制页 HTTP ${res?.status()}  ${page.url().replace(SITE, "")}`);

    // 1. 初始应显示「打开摄像头」
    let t = await text();
    steps.push({ name: "初始显示「打开摄像头」", ok: /打开摄像头/.test(t), note: "" });

    // 2. 点击（底部悬浮按钮，全屏布局）
    const openBtn = page.getByRole("button", { name: /打开摄像头/ }).first();
    await openBtn.waitFor({ state: "visible", timeout: 20_000 });
    // 等 hydrate：点完看状态是否真的变了，没变就再点
    for (let i = 0; i < 4; i += 1) {
      await openBtn.click({ timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(2000);
      t = await text();
      if (/开始录制|姿态模型加载中/.test(t)) break;
    }

    // 3. 摄像头出图后按钮应变成「开始录制」
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      t = await text();
      if (/开始录制|姿态模型加载中/.test(t)) break;
      await page.waitForTimeout(1000);
    }
    steps.push({ name: "摄像头就绪后出现「开始录制」", ok: /开始录制|姿态模型加载中/.test(t), note: "" });

    // 4. 等模型就绪，按钮变「开始录制」且可点
    const startBtn = page.getByRole("button", { name: /^开始录制$/ }).first();
    let enabled = false;
    const dl2 = Date.now() + 120_000;
    while (Date.now() < dl2) {
      if ((await startBtn.count()) > 0 && (await startBtn.isEnabled())) {
        enabled = true;
        break;
      }
      await page.waitForTimeout(1500);
    }
    steps.push({ name: "模型就绪，「开始录制」可点", ok: enabled, note: "" });

    if (enabled) {
      await startBtn.click();
      await page.waitForTimeout(1200);
      t = await text();
      // 倒计时期间底部按钮变成「取消」
      const countdown = /取消/.test(t) || /\b3\b|\b2\b|\b1\b/.test(t);
      steps.push({ name: "点击后进入倒计时", ok: countdown, note: "" });

      // 等倒计时走完进入录制
      const dl3 = Date.now() + 20_000;
      let recording = false;
      while (Date.now() < dl3) {
        t = await text();
        if (/结束录制/.test(t)) {
          recording = true;
          break;
        }
        await page.waitForTimeout(700);
      }
      steps.push({ name: "倒计时结束后开始录制", ok: recording, note: "" });

      if (recording) {
        // 多录一会儿：不足 2 秒会触发「录制时间太短」，那是录制时长问题，
        // 不是按钮逻辑问题，别让它冒充通过
        await page.waitForTimeout(5000);
        const stopBtn = page.getByRole("button", { name: /结束录制/ }).first();
        if (await stopBtn.count()) {
          await stopBtn.click();
          await page.waitForTimeout(2500);
          t = await text();
          const tooShort = /录制时间太短/.test(t);
          steps.push({
            name: "结束录制后进入回放与分段编辑",
            ok: /确认并保存/.test(t) && /分段/.test(t) && !tooShort,
            note: tooShort ? "（录制时长不足 2 秒，检查采样是否在丢帧）" : "",
          });
        }
      }
    }

    console.log("\n=== 步骤 ===");
    for (const s of steps) {
      console.log(`  ${s.ok ? "✓" : "✗"} ${s.name}${s.note}`);
    }

    const failed = steps.filter((s) => !s.ok);
    console.log(`\n结论：${failed.length === 0 ? "录制流程按钮逻辑完整" : `${failed.length} 步未通过`}`);
    if (failed.length) {
      console.log("\n--- 页面文本 ---");
      console.log((await text()).slice(0, 800));
      console.log("\n--- 控制台 ---");
      for (const l of logs.slice(-20)) console.log("  " + l);
      process.exitCode = 1;
    }

    await page.screenshot({ path: "scripts/.record-check.png", fullPage: false });
    console.log("\n截图：scripts/.record-check.png");
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
