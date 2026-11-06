/**
 * 学生端健美操链路冒烟检查（真浏览器 + 真线上站点）。
 *
 * 检查四件事，按顺序：
 *   1. /me/aerobics 能打开，且列出了标准动作（说明库里有 ACTIVE 模板）
 *   2. 点进训练页不被重定向
 *   3. 训练页真的去请求了 /pose/** 资源（wasm + 模型）
 *   4. ModelGate 从「推理运行时」走到「就绪」，或者明确报错
 *
 * 用 --use-fake-device-for-media-stream 给一个合成摄像头，
 * 所以不会真的拍到人，也不会有识别结果——这里只验证「能不能加载」。
 *
 * 运行：
 *   AUTH_SECRET=xxx npx tsx scripts/verify-aerobics-page.ts --sid <Student.id> --uid <User.id>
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
const SID = arg("sid", "");
const NAME = arg("name", "冒烟检查");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

function mintToken(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid: UID, role: "STUDENT", name: NAME, sid: SID, iat: now, exp: now + 1800 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要环境变量 AUTH_SECRET");
  if (!UID || !SID) throw new Error("需要 --uid 与 --sid");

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

  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    permissions: ["camera"],
  });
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
  const poseReqs: string[] = [];
  const allReqs: string[] = [];
  const failedReqs: string[] = [];
  const badReqs: string[] = [];
  const logs: string[] = [];
  page.on("console", (m) => logs.push(m.text()));
  page.on("pageerror", (e) => logs.push(`PAGEERROR ${e.message}`));
  page.on("response", (r) => {
    const u = r.url();
    if (u.includes("/pose/")) poseReqs.push(`${r.status()} ${u.replace(SITE, "")}`);
    // 只记和识别相关的：wasm / task / vision / mediapipe
    if (/\.(wasm|task|mjs)(\?|$)/.test(u) || /mediapipe|vision/i.test(u)) {
      allReqs.push(`${r.status()} ${u.replace(SITE, "")}`);
    }
    if (r.status() >= 400) badReqs.push(`${r.status()} ${u.replace(SITE, "")}`);
  });
  page.on("requestfailed", (r) => {
    failedReqs.push(`${r.failure()?.errorText ?? "?"} ${r.url().replace(SITE, "")}`);
  });

  try {
    // 1. 列表页
    const res = await page.goto(`${SITE}/me/aerobics`, { waitUntil: "networkidle" });
    console.log(`列表页 HTTP ${res?.status()}  ${page.url().replace(SITE, "")}`);
    const listText = (await page.locator("body").innerText()).replace(/\n{2,}/g, "\n");
    console.log("--- 列表页文本 ---");
    console.log(listText.slice(0, 600));
    console.log("------------------");

    const hasRoutine = listText.includes("标准示范") || listText.includes("健美操");
    console.log(`\n列出模板：${hasRoutine ? "是" : "否"}`);

    // 2. 进训练页
    const href = await page
      .locator('a[href*="/me/aerobics/"]')
      .first()
      .getAttribute("href")
      .catch(() => null);
    if (!href) {
      console.log("找不到训练入口链接，停止。");
      process.exitCode = 1;
      return;
    }
    console.log(`训练入口：${href}`);

    const res2 = await page.goto(`${SITE}${href}`, { waitUntil: "domcontentloaded" });
    console.log(`训练页 HTTP ${res2?.status()}  ${page.url().replace(SITE, "")}`);

    // 模型不是进页面就加载的，必须先点「打开摄像头」——这一步同时申请授权和初始化。
    // 坑：domcontentloaded 之后 React 还没 hydrate，此时点击会被丢弃，
    // 所以要点完再确认状态真的变了，没变就再点。
    const startBtn = page.getByRole("button", { name: /打开摄像头/ }).first();
    await startBtn.waitFor({ state: "visible", timeout: 30_000 }).catch(() => {});

    // 摄像头没开时训练页不挂载 PoseStage（不占位置），所以不能用「摄像头未开启」文案判断是否点过；
    // 以「打开摄像头」按钮还在、且没有出现模型/摄像头就绪信号为准。
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const btn = page.getByRole("button", { name: /打开摄像头/ }).first();
      if ((await btn.count()) === 0) break;
      console.log(`点击「打开摄像头」（第 ${attempt} 次）…`);
      await btn.click({ timeout: 10_000 }).catch(() => {});
      // 给 hydration + 授权回调 + 组件挂载一点时间
      await page.waitForTimeout(2500);
      const mounted = await page.locator("[data-pose-ready]").count();
      if (mounted > 0) break;
    }

    // 3. 等模型加载（最多 150 秒）。
    //    就绪的信号不是「就绪」这两个字（ModelGate 到 ready 后会被画面覆盖），
    //    而是 HUD 上出现 delegate 徽标 + 「n/33 点」计数。
    const deadline = Date.now() + 150_000;
    let lastStage = "";
    let ready = false;
    while (Date.now() < deadline) {
      const t = await page.locator("body").innerText().catch(() => "");
      const m = /正在[^\n]{2,12}/.exec(t);
      lastStage = m ? m[0] : "";
      if (/加载失败|无法访问摄像头|不支持 WebAssembly/.test(t)) break;
      if (/(GPU|CPU)[\s\S]{0,20}\d+\/33\s*点/.test(t)) {
        ready = true;
        break;
      }
      // 沉浸式训练页关了 HUD，用 PoseStage 的 data 钩子判断
      if (await page.locator('[data-pose-ready="true"]').count()) {
        ready = true;
        break;
      }
      if (/就绪/.test(t) && !lastStage) {
        ready = true;
        break;
      }
      await page.waitForTimeout(1500);
    }
    if (!ready && lastStage) console.log(`\n等待结束时仍在：${lastStage}`);

    const body = (await page.locator("body").innerText().catch(() => "")).replace(/\n{2,}/g, "\n");
    console.log("\n--- 训练页文本（前 700 字）---");
    console.log(body.slice(0, 700));
    console.log("------------------------------");

    console.log(`\n=== 识别相关请求（${allReqs.length} 条）===`);
    for (const r of allReqs) console.log("  " + r);
    if (badReqs.length) {
      console.log(`\n=== HTTP 4xx/5xx（${badReqs.length} 条）===`);
      for (const r of badReqs) console.log("  " + r);
    }
    if (failedReqs.length) {
      console.log(`\n=== 网络失败（${failedReqs.length} 条）===`);
      for (const r of failedReqs) console.log("  " + r);
    }

    const failed = /加载失败|无法访问摄像头|不支持 WebAssembly/.test(body);
    const conclusion = failed
      ? "模型或摄像头不可用"
      : ready && allReqs.length > 0
        ? "模型加载成功，训练页可用"
        : ready
          ? "界面已就绪，但没抓到识别资源请求（可能来自缓存）"
          : `未进入就绪状态（停在：${lastStage || "未知"}）`;
    console.log(`\n结论：${conclusion}`);

    if (failed || !ready) {
      console.log("\n--- 控制台 ---");
      for (const l of logs.slice(-30)) console.log("  " + l);
      process.exitCode = 1;
    }

    await page.screenshot({ path: "scripts/.aerobics-check.png", fullPage: false });
    console.log("\n截图：scripts/.aerobics-check.png");
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
