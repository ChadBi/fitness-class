/**
 * 登录页视觉快照：多种视口 × 明暗两套主题。
 *
 * 除了截图，还检查三件容易翻车的事：
 *  1. 是否出现横向溢出（`scrollWidth > innerWidth`）——中文大字 + clamp 最容易撑破；
 *  2. 是否出现纵向滚动条（登录页应该一屏放下）；
 *  3. 关键元素是否互相遮挡（顶部主题开关、卡片、封面大字）。
 *
 * 运行：npx tsx scripts/shot-login.ts [--site http://localhost:3000]
 */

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

const SITE = arg("site", "http://localhost:3000").replace(/\/+$/, "");
/** 想拍错误态就传 --path "/login?e=bad" */
const PATH = arg("path", "/login");

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1080x700", width: 1080, height: 700 },
  { name: "390x844", width: 390, height: 844 },
];

const CHECK_JS = `(() => {
  const de = document.documentElement;
  const overflowX = de.scrollWidth - window.innerWidth;
  const overflowY = de.scrollHeight - window.innerHeight;
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    // 隐藏的元素（手机上左侧封面）getBoundingClientRect 是 0，别当成「贴左边」
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || el.offsetParent === null) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  };
  return {
    overflowX: overflowX,
    overflowY: overflowY,
    h1: box("h1"),
    card: box("form") ? box("form") : box("main section:last-child > div"),
    theme: box('button[aria-label*="切换到"]'),
    h1Font: (() => {
      const el = document.querySelector("h1");
      return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
    })(),
  };
})()`;

interface Check {
  overflowX: number;
  overflowY: number;
  h1: { x: number; y: number; w: number; h: number } | null;
  card: { x: number; y: number; w: number; h: number } | null;
  theme: { x: number; y: number; w: number; h: number } | null;
  h1Font: number;
}

async function main() {
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      const errs: string[] = [];
      page.on("pageerror", (e) => errs.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errs.push(m.text().slice(0, 160));
      });

      await page.goto(`${SITE}${PATH}`, { waitUntil: "networkidle", timeout: 60_000 });
      await page.waitForTimeout(700);

      for (const theme of ["light", "dark"] as const) {
        await page.evaluate(`document.documentElement.classList.${theme === "light" ? "add" : "remove"}("light")`);
        await page.waitForTimeout(350);
        const c = (await page.evaluate(CHECK_JS)) as Check;
        const suffix = PATH === "/login" ? "" : "-alt";
        const file = `scripts/.login-${vp.name}-${theme}${suffix}.png`;
        await page.screenshot({ path: file, fullPage: false });

        const flags: string[] = [];
        if (c.overflowX > 0) flags.push(`横向溢出 ${c.overflowX}px`);
        if (c.overflowY > 0) flags.push(`纵向溢出 ${c.overflowY}px`);
        if (c.h1 && c.h1.x < 24) flags.push(`标题贴左边 ${c.h1.x}px`);
        if (c.theme && c.card) {
          const overlap =
            c.theme.x < c.card.x + c.card.w &&
            c.card.x < c.theme.x + c.theme.w &&
            c.theme.y < c.card.y + c.card.h &&
            c.card.y < c.theme.y + c.theme.h;
          if (overlap) flags.push("主题开关压住卡片");
        }

        console.log(
          `${vp.name} ${theme.padEnd(5)}  h1=${c.h1Font.toFixed(0)}px @x${c.h1?.x ?? "?"}  ` +
            `卡片 ${c.card?.w ?? "?"}×${c.card?.h ?? "?"}  ${flags.length ? "⚠ " + flags.join(" / ") : "✓ 正常"}`
        );
        console.log(`   → ${file}`);
      }

      if (errs.length) {
        console.log(`   控制台：${errs.slice(0, 3).join(" | ")}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
