/**
 * 登录流程端到端检查。
 *
 * 这次把登录卡片改成了客户端组件（为了密码可见切换和「点一下填入」），
 * 表单仍然走 server action。**这是唯一有回归风险的地方**：
 * server action 从客户端组件提交、带上受控 input 的值，必须真的能登录。
 *
 * 检查项：
 *  1. 点演示账号 → 两个 input 被填上；
 *  2. 提交 → 真的跳到对应角色的首页（不是原地刷新、不是报错）；
 *  3. 密码可见切换真的把 type 从 password 换成 text；
 *  4. 错误账号 → 回到 /login?e=bad 且显示提示。
 *
 * 运行：npx tsx scripts/check-login-flow.ts [--site http://localhost:3000]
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
const steps: Array<{ name: string; ok: boolean; note: string }> = [];

async function main() {
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(e.message));

  try {
    await page.goto(`${SITE}/login`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    /* 1. 点「教师」演示账号 */
    const teacherRow = page.getByRole("button", { name: /教师\s*13900000001/ }).first();
    await teacherRow.click();
    await page.waitForTimeout(300);
    const account = await page.inputValue("#loginName, input[name=loginName]");
    const password = await page.inputValue("input[name=password]");
    steps.push({
      name: "点演示账号能填入账号与密码",
      ok: account === "13900000001" && password === "jndx123456",
      note: `${account} / ${password}`,
    });

    /* 2. 密码可见切换 */
    const before = await page.getAttribute("input[name=password]", "type");
    await page.getByRole("button", { name: /显示密码|隐藏密码/ }).click();
    await page.waitForTimeout(200);
    const after = await page.getAttribute("input[name=password]", "type");
    steps.push({
      name: "密码可见切换生效",
      ok: before === "password" && after === "text",
      note: `${before} → ${after}`,
    });

    /* 3. 真的登录 */
    await page.getByRole("button", { name: /^登录$/ }).click();
    const dl = Date.now() + 30_000;
    let landed = "";
    while (Date.now() < dl) {
      const u = new URL(page.url());
      if (u.pathname !== "/login") {
        landed = u.pathname;
        break;
      }
      await page.waitForTimeout(500);
    }
    steps.push({
      name: "提交后跳转到教师首页",
      ok: landed.startsWith("/teacher"),
      note: landed || "仍停在 /login",
    });

    /* 4. 错误密码 */
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p2 = await ctx2.newPage();
    await p2.goto(`${SITE}/login`, { waitUntil: "networkidle" });
    await p2.fill("input[name=loginName]", "13900000001");
    await p2.fill("input[name=password]", "wrong-password");
    await p2.getByRole("button", { name: /^登录$/ }).click();
    await p2.waitForTimeout(2500);
    const txt = await p2.locator("body").innerText();
    steps.push({
      name: "错误密码显示提示且留在登录页",
      ok: /账号或密码错误/.test(txt) && new URL(p2.url()).pathname === "/login",
      note: p2.url().replace(SITE, ""),
    });
    await ctx2.close();

    console.log("=== 步骤 ===");
    for (const s of steps) console.log(`  ${s.ok ? "✓" : "✗"} ${s.name}${s.note ? `　${s.note}` : ""}`);
    const failed = steps.filter((s) => !s.ok);
    console.log(`\n结论：${failed.length === 0 ? "登录流程完整" : `${failed.length} 步未通过`}`);
    if (errs.length) console.log(`\n页面异常：${errs.slice(0, 3).join(" | ")}`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
