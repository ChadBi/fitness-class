/**
 * 内页视觉截图：用演示账号真实登录三种角色，截取主要页面的明暗两套。
 * 运行：npx tsx scripts/shot-inner.ts [--site http://localhost:3000]
 * 输出到 .shots/inner/（已在 .gitignore 中）。只读，不改任何业务数据。
 */
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";

const i = process.argv.indexOf("--site");
const site = (i >= 0 ? process.argv[i + 1] : "http://localhost:3000").replace(/\/+$/, "");
const exe = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(fs.existsSync);

const ROLES = [
  { name: "admin", account: "13800000000", password: "jndx123456", pages: ["/admin", "/admin/teachers", "/admin/audit"] },
  { name: "teacher", account: "13900000001", password: "jndx123456", pages: ["/teacher", "@class", "@class/entry", "/teacher/aerobics"] },
  { name: "student", account: "2023010001", password: "010001", pages: ["/me", "/me/advice", "/me/aerobics"] },
];

async function login(page: Page, account: string, password: string) {
  await page.goto(`${site}/login`, { waitUntil: "networkidle" });
  await page.getByLabel("账号", { exact: true }).fill(account);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: /^登录$/ }).click();
  await page.waitForURL((u) => u.pathname !== "/login", { timeout: 60_000 });
}

async function main() {
  if (!exe) throw new Error("Chrome or Edge is required");
  fs.mkdirSync(".shots/inner", { recursive: true });
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const errors: string[] = [];
  for (const role of ROLES) {
    for (const theme of ["dark", "light"] as const) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(`${role.name}: ${e.message}`));
      await login(page, role.account, role.password);
      await page.evaluate((t) => { localStorage.setItem("theme", t); }, theme);
      let classPath = "";
      for (const target of role.pages) {
        if (target.startsWith("@class") && !classPath) {
          await page.goto(`${site}/teacher`, { waitUntil: "networkidle" });
          const href = await page.locator('a[href^="/teacher/"]').evaluateAll((as) =>
            as.map((a) => a.getAttribute("href") ?? "").find((h) => /^\/teacher\/[^/]+$/.test(h) && !/aerobics|settings/.test(h)) ?? "");
          classPath = href;
        }
        const path = target.startsWith("@class") ? target.replace("@class", classPath) : target;
        if (!path || path.startsWith("/entry")) continue;
        const res = await page.goto(`${site}${path}`, { waitUntil: "networkidle" });
        const file = `.shots/inner/${role.name}${path.replace(/\/[a-z0-9]{20,}/gi, "/x").replace(/\//g, "_")}-${theme}.png`;
        await page.screenshot({ path: file, fullPage: false });
        console.log(`${res?.status()} ${file}`);
      }
      await ctx.close();
    }
  }
  await browser.close();
  if (errors.length) { console.log("ERRORS:\n" + errors.join("\n")); process.exitCode = 1; }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
