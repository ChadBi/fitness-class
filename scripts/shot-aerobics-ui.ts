/**
 * 教师端健美操页面与手机端训练页截图（视觉自查用）。
 * 运行：npx tsx scripts/shot-aerobics-ui.ts [--site http://localhost:3000]
 * 输出 .shots/aerobic-ui/（已忽略）。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { chromium } from "playwright-core";

const arg = (n: string, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const SITE = arg("site", "http://localhost:3000").replace(/\/+$/, "");
const CAM = arg("cam") ? `${process.cwd()}/${arg("cam")}`.replace(/\\/g, "/") : "";

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要 AUTH_SECRET");
  const prisma = new PrismaClient();
  const teacher = await prisma.user.findFirst({ where: { loginName: "13900000001" }, select: { id: true, displayName: true } });
  const student = await prisma.user.findFirst({ where: { loginName: "2023010001" }, select: { id: true, displayName: true, studentId: true } });
  const withVideo = await prisma.aerobicRoutine.findFirst({
    where: { status: "ACTIVE", videoPath: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true },
  });
  const plain = await prisma.aerobicRoutine.findFirst({
    where: { status: "ACTIVE", videoPath: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true },
  });
  await prisma.$disconnect();
  if (!teacher || !student?.studentId) throw new Error("本地库缺少演示账号");
  console.log(`带视频套路：${withVideo?.name ?? "无"}；无视频套路：${plain?.name ?? "无"}`);

  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const mint = (payload: Record<string, unknown>) => {
    const now = Math.floor(Date.now() / 1000);
    const h = b64({ alg: "HS256", typ: "JWT" });
    const p = b64({ ...payload, iat: now, exp: now + 3600 });
    return `${h}.${p}.${crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
  };

  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(fs.existsSync);
  if (!exe) throw new Error("找不到 Chrome");
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      ...(CAM ? [`--use-file-for-fake-video-capture=${CAM}`] : []),
    ],
  });
  fs.mkdirSync(".shots/aerobic-ui", { recursive: true });
  const errors: string[] = [];

  // ── 桌面：教师端 ──
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera"] });
  await ctx.addCookies([
    {
      name: "fc_session",
      value: mint({ uid: teacher.id, role: "TEACHER", name: teacher.displayName }),
      domain: new URL(SITE).hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await ctx.addInitScript(() => localStorage.setItem("theme", "dark"));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${SITE}/teacher/aerobics`, { waitUntil: "networkidle" });
  await page.screenshot({ path: ".shots/aerobic-ui/1-teacher-list.png" });

  if (withVideo) {
    await page.goto(`${SITE}/teacher/aerobics/${withVideo.id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: ".shots/aerobic-ui/2-teacher-detail-video.png", fullPage: true });
  }
  if (plain) {
    await page.goto(`${SITE}/teacher/aerobics/${plain.id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: ".shots/aerobic-ui/3-teacher-detail-plain.png" });
  }

  // 录制页：开摄像头 → 录 3 秒 → 回放（看视图切换与保存表单）
  await page.goto(`${SITE}/teacher/aerobics/record`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /打开摄像头/ }).first().click().catch(() => {});
  const start = page.getByRole("button", { name: /开始录制/ });
  await start.waitFor({ state: "visible", timeout: 120_000 }).catch(() => {});
  const dl = Date.now() + 120_000;
  while (Date.now() < dl && !(await start.isEnabled().catch(() => false))) await page.waitForTimeout(1000);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: ".shots/aerobic-ui/4-record-ready.png" });
  await start.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: ".shots/aerobic-ui/5-record-countdown.png" });
  await page.getByRole("button", { name: /结束录制/ }).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: ".shots/aerobic-ui/6-recording.png" });
  await page.getByRole("button", { name: /结束录制/ }).first().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: ".shots/aerobic-ui/7-record-preview.png" });
  await ctx.close();

  // ── 手机：学生训练页 ──
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    permissions: ["camera"],
  });
  await mctx.addCookies([
    {
      name: "fc_session",
      value: mint({ uid: student.id, role: "STUDENT", name: student.displayName, sid: student.studentId }),
      domain: new URL(SITE).hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await mctx.addInitScript(() => localStorage.setItem("theme", "dark"));
  const mp = await mctx.newPage();
  const target = withVideo ?? plain;
  if (target) {
    await mp.goto(`${SITE}/me/aerobics/${target.id}`, { waitUntil: "networkidle" });
    await mp.waitForTimeout(2000);
    await mp.screenshot({ path: ".shots/aerobic-ui/8-mobile-preview.png" });
    const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(`手机端横向溢出：${overflow}px`);
    await mp.goto(`${SITE}/me/aerobics`, { waitUntil: "networkidle" });
    await mp.screenshot({ path: ".shots/aerobic-ui/9-mobile-list.png" });
  }
  await mctx.close();
  await browser.close();
  if (errors.length) console.log("页面异常：\n" + errors.slice(0, 5).join("\n"));
  console.log("截图完成：.shots/aerobic-ui/");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
