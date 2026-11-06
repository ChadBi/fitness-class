/**
 * 登录页粒子动效的多帧截图：入场、人形、变形中、跑道、字样，明暗两套。
 * 运行：npx tsx scripts/shot-login-frames.ts [--site http://localhost:3000] [--w 1920 --h 1080]
 * 输出到 .shots/login-v3/（已在 .gitignore 中）。
 */
import fs from "node:fs";
import { chromium } from "playwright-core";

function arg(name: string, fallback: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const site = arg("site", "http://localhost:3000").replace(/\/+$/, "");
const width = Number(arg("w", "1920"));
const height = Number(arg("h", "1080"));
const only = arg("theme", "both");
const exe = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(fs.existsSync);

async function main() {
  if (!exe) throw new Error("Chrome or Edge is required");
  fs.mkdirSync(".shots/login-v3", { recursive: true });
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors: string[] = [];
  for (const theme of ["dark", "light"] as const) {
    if (only !== "both" && only !== theme) continue;
    const ctx = await browser.newContext({ viewport: { width, height } });
    await ctx.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, theme);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(`${site}/login`, { waitUntil: "networkidle" });
    const tag = `${width}x${height}-${theme}`;
    // 按引擎自己的时钟取帧（data-clock），不受页面加载与编译耗时影响
    for (const [name, at] of [["intro", 1.0], ["runner", 5.0], ["morph", 10.2], ["track", 13.5], ["text", 20.0]] as const) {
      await page.waitForFunction((t) => Number(document.querySelector<HTMLCanvasElement>("canvas.login-canvas")?.dataset.clock ?? 0) >= t, at, { timeout: 60_000 });
      await page.screenshot({ path: `.shots/login-v3/${tag}-${name}.png` });
    }
    const state = await page.locator("canvas.login-canvas").getAttribute("data-particles");
    const frame = await page.locator("canvas.login-canvas").getAttribute("data-frame");
    console.log(`${tag}: particles=${state} frame=${frame}`);
    await ctx.close();
  }
  await browser.close();
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
