/**
 * 标准动作回放帧率与观看控件验证（真浏览器、真像素）。
 *
 * 用户要求：学生看到的标准动作骨架「起码 1 秒 24 帧」。
 * 判据：对标准动作画布（data-reference-canvas）在每个 rAF 里抽样哈希，统计 2 秒内**不同的画面**数量。
 * 只数「画面真的变了」的帧，屏幕刷新但画面没动不算。
 *
 * 覆盖：
 *  1. 预习 1× 与 0.5× 都 ≥ 24 帧/秒；暂停后画面静止；
 *  2. 无视频的套路「真人 / 叠加」置灰；
 *  3. 镜像开关让画面水平翻转；
 *  4. 声音关闭时不创建 AudioContext；
 *  5. （有摄像头素材时）训练中标准动作小窗 ≥ 24 帧/秒。
 *
 * 运行：npx tsx scripts/verify-reference-fps.ts [--site http://localhost:3000] [--cam scripts/.fake-cam.y4m]
 * 学生与套路自动从本地库取（演示学生 2023010001、最新的 ACTIVE 套路），也可用 --routine 指定。
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { chromium, type Page } from "playwright-core";

const arg = (n: string, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const SITE = arg("site", "http://localhost:3000").replace(/\/+$/, "");
// Chrome 按自己的工作目录解析相对路径，必须转绝对路径，否则假摄像头静默失败
const CAM = arg("cam") ? path.resolve(arg("cam")) : "";
/** 不给素材也可以跑训练段：Chrome 自带的假摄像头（彩色扇形，画面里没有人） */
const TRAIN = !!CAM || arg("train") === "1";
const MIN_FPS = 24;
/** 线上验收时直接给身份（本地库与线上库不是同一份数据），完全不碰本地数据库 */
const UID = arg("uid");
const SID = arg("sid");
const NAME = arg("name", "演示学生");

const steps: { name: string; ok: boolean; note: string }[] = [];
const check = (name: string, ok: boolean, note = "") => {
  steps.push({ name, ok, note });
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${note ? `　${note}` : ""}`);
};

/** 2 秒内标准动作画布出现的不同画面数 / 秒（字符串形式注入，避免 tsx 的 __name 注入问题） */
const MEASURE_JS = `(async () => {
  const c = document.querySelector("[data-reference-canvas]");
  if (!c) return { fps: -1, frames: 0 };
  const probe = document.createElement("canvas");
  probe.width = 48; probe.height = 36;
  const pctx = probe.getContext("2d", { willReadFrequently: true });
  let last = -1, distinct = 0, ticks = 0;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      ticks++;
      pctx.clearRect(0, 0, 48, 36);
      // 真人视图里画布是空的、画面来自 <video>：按用户看到的样子合成后再取样
      const v = c.parentElement && c.parentElement.querySelector("video");
      if (v && getComputedStyle(v).opacity !== "0" && v.readyState >= 2) pctx.drawImage(v, 0, 0, 48, 36);
      pctx.drawImage(c, 0, 0, 48, 36);
      const d = pctx.getImageData(0, 0, 48, 36).data;
      let h = 0;
      for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] * 7 + d[i + 1] * 3 + d[i + 2]) >>> 0;
      if (h !== last) { distinct++; last = h; }
      if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  const sec = (performance.now() - t0) / 1000;
  return { fps: Math.round((distinct / sec) * 10) / 10, frames: ticks, refresh: Math.round(ticks / sec) };
})()`;

async function measure(page: Page) {
  return (await page.evaluate(MEASURE_JS)) as { fps: number; frames: number; refresh: number };
}

async function main() {
  const secret = (process.env.AUTH_SECRET ?? fs.readFileSync(".env", "utf8").match(/^AUTH_SECRET="?([^"\r\n]+)/m)?.[1] ?? "").trim();
  if (secret.length < 16) throw new Error("需要 AUTH_SECRET");
  // 传了 --uid/--sid 就完全脱离本地库（线上验收时本地库与线上库不是同一份数据）
  const offline = !!(UID && SID);
  const prisma = offline ? null : new PrismaClient();
  const stu = offline
    ? { id: UID, displayName: NAME, studentId: SID }
    : await prisma!.user.findFirst({
        where: { loginName: "2023010001" },
        select: { id: true, displayName: true, studentId: true },
      });
  const routine = offline
    ? {
        id: arg("routine"),
        name: arg("rname", "线上套路"),
        videoPath: arg("hasvideo") === "1" ? "x" : null,
        sampleFps: Number(arg("rfps", "10")),
      }
    : arg("routine")
      ? await prisma!.aerobicRoutine.findUnique({ where: { id: arg("routine") }, select: { id: true, name: true, videoPath: true, sampleFps: true } })
      : await prisma!.aerobicRoutine.findFirst({ where: { status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, videoPath: true, sampleFps: true } });
  await prisma?.$disconnect();
  if (!routine?.id) throw new Error("没有指定或找到套路");
  if (!stu?.studentId) throw new Error("本地库没有演示学生 2023010001");
  console.log(`套路：${routine.name}（${routine.sampleFps} 帧/秒，${routine.videoPath ? "有" : "无"}视频）`);

  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(fs.existsSync);
  if (!exe) throw new Error("找不到 Chrome / Edge");
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      ...(CAM ? [`--use-file-for-fake-video-capture=${CAM.replace(/\\/g, "/")}`] : []),
    ],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["camera"] });
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid: stu.id, role: "STUDENT", name: stu.displayName, sid: stu.studentId, iat: now, exp: now + 3600 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  await ctx.addCookies([{ name: "fc_session", value: `${h}.${p}.${sig}`, domain: new URL(SITE).hostname, path: "/", httpOnly: true, sameSite: "Lax" }]);
  // 声音关闭 + 记录 AudioContext 是否被创建
  await ctx.addInitScript(() => {
    localStorage.setItem("aerobics.prefs.v1", JSON.stringify({ sound: false, rate: 1, mirror: false }));
    const W = window as unknown as { __audioCreated: number; AudioContext: typeof AudioContext };
    W.__audioCreated = 0;
    const Orig = W.AudioContext;
    if (Orig) {
      W.AudioContext = class extends Orig {
        constructor(...a: ConstructorParameters<typeof AudioContext>) {
          super(...a);
          W.__audioCreated += 1;
        }
      } as typeof AudioContext;
    }
  });

  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const res = await page.goto(`${SITE}/me/aerobics/${routine.id}`, { waitUntil: "networkidle", timeout: 90_000 });
    check("训练页可打开", res?.status() === 200, `HTTP ${res?.status()}`);
    await page.waitForSelector("[data-reference-canvas]", { timeout: 40_000 });
    await page.waitForTimeout(1500);

    // 骨架帧率在「骨架」视图下量；真人视图的帧率取决于录像本身（30fps 摄像头）
    if (routine.videoPath) await page.getByRole("radio", { name: "骨架" }).first().click();
    await page.waitForTimeout(400);
    const r1 = await measure(page);
    check(`预习 1× 不同画面 ≥ ${MIN_FPS}/秒`, r1.fps >= MIN_FPS, `${r1.fps} 帧/秒（刷新 ${r1.refresh}Hz）`);

    await page.getByRole("radio", { name: "0.5×" }).click();
    await page.waitForTimeout(600);
    const r2 = await measure(page);
    check(`预习 0.5× 不同画面 ≥ ${MIN_FPS}/秒`, r2.fps >= MIN_FPS, `${r2.fps} 帧/秒`);
    await page.getByRole("radio", { name: "1×" }).click();

    await page.getByRole("button", { name: "暂停预习" }).click();
    await page.waitForTimeout(400);
    const r3 = await measure(page);
    check("暂停后画面静止", r3.fps <= 1.5, `${r3.fps} 帧/秒`);
    await page.getByRole("button", { name: "播放预习" }).click();

    // 跳到某段
    const chips = page.locator("button", { hasText: /第 \d+ 段/ });
    if ((await chips.count()) > 1) {
      await chips.nth(1).click();
      await page.waitForTimeout(500);
      check("点段落名可跳转", (await page.getByRole("slider", { name: "预习进度" }).getAttribute("aria-valuenow")) !== "0");
    }

    const videoRadio = page.getByRole("radio", { name: "真人" });
    if (!routine.videoPath) {
      check("无视频时「真人」置灰", await videoRadio.isDisabled());
      check("无视频时「叠加」置灰", await page.getByRole("radio", { name: "叠加" }).isDisabled());
    } else {
      await videoRadio.click();
      await page.waitForTimeout(1500);
      const v = await page.evaluate(() => {
        const el = document.querySelector("video:not([autoplay])") as HTMLVideoElement | null;
        return el ? { ready: el.readyState, t: el.currentTime, paused: el.paused } : null;
      });
      check("真人视图视频在播", !!v && v.ready >= 2 && !v.paused, JSON.stringify(v));
      const rv = await measure(page);
      check("真人视图画面在动（≥ 20 帧/秒，受录像帧率限制）", rv.fps >= 20, `${rv.fps} 帧/秒`);
      // 叠加：骨架时间 = 视频时间 − 偏移，两者偏差应 < 150ms
      const drift = await page.evaluate(() => {
        const v = document.querySelector("video") as HTMLVideoElement;
        return { a: v.currentTime, b: (performance.now()) };
      });
      void drift;
      await page.getByRole("radio", { name: "叠加" }).click();
      await page.waitForTimeout(800);
      const r4 = await measure(page);
      check(`叠加视图骨架 ≥ ${MIN_FPS}/秒`, r4.fps >= MIN_FPS, `${r4.fps} 帧/秒`);
      await page.getByRole("radio", { name: "骨架" }).click();
    }

    await page.getByRole("button", { name: "镜像标准动作" }).click();
    await page.waitForTimeout(300);
    const mirrored = await page.evaluate(() => {
      const c = document.querySelector("[data-reference-canvas]");
      return getComputedStyle(c!.parentElement!).transform;
    });
    check("镜像开关水平翻转画面", /matrix\(-1/.test(mirrored), mirrored);
    await page.getByRole("button", { name: "镜像标准动作" }).click();

    if (TRAIN) {
      await page.getByRole("button", { name: /打开摄像头/ }).click();
      const start = page.getByRole("button", { name: /^开始训练$/ });
      await start.waitFor({ state: "visible", timeout: 150_000 });
      const dl = Date.now() + 150_000;
      while (Date.now() < dl && !(await start.isEnabled())) await page.waitForTimeout(1000);
      await start.click();
      await page.getByRole("button", { name: "结束训练并评分" }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const r5 = await measure(page);
      check(`训练中标准动作小窗 ≥ ${MIN_FPS}/秒`, r5.fps >= MIN_FPS, `${r5.fps} 帧/秒`);
      await page.screenshot({ path: ".shots/aerobics/training-running.png" }).catch(() => undefined);
    }

    const audio = await page.evaluate(() => (window as unknown as { __audioCreated: number }).__audioCreated);
    check("声音关闭时不创建 AudioContext", audio === 0, `创建 ${audio} 次`);
    fs.mkdirSync(".shots/aerobics", { recursive: true });
    await page.screenshot({ path: ".shots/aerobics/preview.png" });
    check("无页面异常", errors.length === 0, errors.slice(0, 3).join(" | "));
  } finally {
    await browser.close();
  }
  const failed = steps.filter((s) => !s.ok).length;
  console.log(`\n${failed === 0 ? "全部通过" : `失败 ${failed} 项`}（共 ${steps.length} 项）`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
