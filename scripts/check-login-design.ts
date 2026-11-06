/** UI regression checks against a running local server; no business data is changed. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type BrowserContext } from "playwright-core";

const site = process.env.LOGIN_CHECK_SITE ?? "http://localhost:3000";
const executablePath = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find(fs.existsSync);
const viewports = [
  { width: 1672, height: 941 }, { width: 1920, height: 1080 },
  { width: 1440, height: 900 }, { width: 1080, height: 700 },
  { width: 390, height: 844 }, { width: 320, height: 740 },
  { width: 844, height: 390 }, { width: 390, height: 520 },
];

async function main() {
  assert(executablePath, "Chrome or Edge is required");
  fs.mkdirSync(".shots/login", { recursive: true });
  // 无头 Chrome 默认可能关掉 WebGL；用 SwiftShader 保证粒子层真的在跑
  const browser = await chromium.launch({ executablePath, headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors: string[] = [];
  const observe = (context: BrowserContext, allowImageFailures = false) => context.on("page", (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const url = message.location().url;
      if (url.endsWith("/favicon.ico") || (allowImageFailures && url.includes("/images/login/"))) return;
      errors.push(message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
        errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
      }
    });
  });
  try {
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
      observe(context);
      const page = await context.newPage();
      const response = await page.goto(`${site}/login`, { waitUntil: "networkidle" });
      assert.equal(response?.status(), 200);
      await page.getByRole("heading", { name: "欢迎登录" }).waitFor();
      for (const theme of ["light", "dark"] as const) {
        await page.getByRole("button", { name: theme === "light" ? "切换到浅色" : "切换到深色" }).click();
        assert.equal(await page.evaluate(() => document.documentElement.classList.contains("light")), theme === "light");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(overflow <= 0, `${viewport.width}x${viewport.height}: horizontal overflow ${overflow}`);
        const field = page.getByLabel("账号", { exact: true });
        await field.scrollIntoViewIfNeeded();
        assert(await field.isVisible());
        await page.getByRole("button", { name: /^学生/ }).scrollIntoViewIfNeeded();
        assert(await page.getByRole("button", { name: /^学生/ }).isVisible());
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `.shots/login/${viewport.width}x${viewport.height}-${theme}.png`, fullPage: true });
      }
      console.log(`PASS layout ${viewport.width}x${viewport.height} both themes`);
      await context.close();
    }

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    observe(context);
    const page = await context.newPage();
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector(".login-page")) {
          (window as unknown as { firstLoginPaintLight: boolean }).firstLoginPaintLight = document.documentElement.classList.contains("light");
          observer.disconnect();
        }
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto(`${site}/login`, { waitUntil: "networkidle" });
    assert.equal(await page.evaluate(() => localStorage.getItem("theme")), "light");
    assert.equal(await page.evaluate(() => (window as unknown as { firstLoginPaintLight: boolean }).firstLoginPaintLight), true);
    await page.getByRole("button", { name: "切换到深色" }).click();
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.evaluate(() => localStorage.getItem("theme")), "dark");
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("light")), false);
    console.log("PASS initial light before content, dark theme persists on reload");

    const canvas = page.locator("canvas.login-canvas");
    await page.waitForFunction(() => document.querySelector("canvas.login-canvas")?.getAttribute("data-particles") === "running", null, { timeout: 30_000 });
    const offsets = () => canvas.getAttribute("data-frame");
    await page.waitForTimeout(1100);
    const movingBefore = await offsets();
    await page.screenshot({ path: ".shots/login/motion-dark-before.png" });
    await page.waitForTimeout(600);
    assert.notDeepEqual(await offsets(), movingBefore, "WebGL particle frames should advance");
    await page.screenshot({ path: ".shots/login/motion-dark-after.png" });
    console.log("PASS WebGL particle layer is running");

    await page.getByLabel("账号", { exact: true }).focus();
    assert.equal(await page.locator(".login-page").getAttribute("data-ambient-paused"), "false");
    const before = await offsets();
    await page.getByLabel("账号", { exact: true }).fill("13900000001");
    // data-frame 每 4 帧写一次；无头 SwiftShader 经公网约 24 fps，窗口留足 600ms
    await page.waitForTimeout(600);
    assert.notDeepEqual(await offsets(), before, "Account input must not pause the particles");
    const passwordBefore = await offsets();
    await page.getByLabel("密码", { exact: true }).fill("typing-test");
    await page.waitForTimeout(600);
    assert.notDeepEqual(await offsets(), passwordBefore, "Password input must not pause the particles");
    await page.getByRole("button", { name: "切换到浅色" }).focus();
    assert.equal(await page.locator(".login-page").getAttribute("data-ambient-paused"), "false");
    console.log("PASS focusing and typing in both fields keeps ambient motion running");

    await page.getByRole("button", { name: "切换到浅色" }).click();
    await page.waitForTimeout(350);
    const lightBefore = await offsets();
    await page.screenshot({ path: ".shots/login/motion-light-before.png" });
    await page.waitForTimeout(600);
    assert.notDeepEqual(await offsets(), lightBefore);
    await page.screenshot({ path: ".shots/login/motion-light-after.png" });
    console.log("PASS light-theme particles keep running after a theme switch");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(100);
    assert.equal(await canvas.getAttribute("data-particles"), "static");
    const staticBefore = await offsets();
    await page.waitForTimeout(250);
    assert.deepEqual(await offsets(), staticBefore);
    assert(await canvas.isVisible(), "reduced motion keeps one static particle frame");
    assert.equal(await page.locator("h1").evaluate((el) => getComputedStyle(el).opacity), "1");
    console.log("PASS reduced motion leaves content visible and artwork static");

    await page.goto(`${site}/login?e=locked&s=60`, { waitUntil: "networkidle" });
    assert.match(await page.locator(".login-error[role=alert]").innerText(), /60 秒后可重试/);
    await page.setViewportSize({ width: 390, height: 520 });
    await page.getByRole("button", { name: /^学生/ }).scrollIntoViewIfNeeded();
    assert(await page.getByRole("button", { name: /^学生/ }).isVisible());
    await page.screenshot({ path: ".shots/login/error-short-mobile.png", fullPage: true });
    console.log("PASS error state remains reachable on short mobile viewport");

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const role of [
      { name: "管理员", path: "/admin" },
      { name: "教师", path: "/teacher" },
      { name: "学生", path: "/me" },
    ]) {
      await context.clearCookies();
      await page.goto(`${site}/login`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "切换到深色" }).click();
      await page.getByRole("button", { name: new RegExp(`^${role.name}`) }).click();
      await page.route("**/login", async (route) => {
        if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 350));
        await route.continue();
      });
      const submitting = page.getByLabel("密码", { exact: true }).press("Enter");
      const pending = page.getByRole("button", { name: "正在登录…" });
      await pending.waitFor();
      assert(await pending.isDisabled());
      await submitting;
      await page.waitForURL((url) => url.pathname === role.path, { timeout: 30_000 });
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains("light")), false);
      console.log(`PASS ${role.name}: Enter submits, pending is disabled, role redirect and dark theme preserved`);
      await page.unroute("**/login");
    }

    await context.close();
    const blocked = await browser.newContext({ reducedMotion: "reduce" });
    observe(blocked, true);
    await blocked.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new Error("Storage disabled"); } });
    });
    const blockedPage = await blocked.newPage();
    await blockedPage.route("**/images/login/**", (route) => route.abort());
    await blockedPage.goto(`${site}/login`, { waitUntil: "networkidle" });
    assert.equal(await blockedPage.evaluate(() => document.documentElement.classList.contains("light")), true);
    await blockedPage.getByRole("button", { name: /^教师/ }).click();
    assert.equal(await blockedPage.getByLabel("账号", { exact: true }).inputValue(), "13900000001");
    await blockedPage.getByRole("button", { name: "显示密码" }).click();
    assert.equal(await blockedPage.locator("input[name=password]").getAttribute("type"), "text");
    console.log("PASS storage and image failures preserve usable light login form");
    await blocked.close();

    // 不支持 WebGL2 的浏览器：退回静态体育场背景，表单照常可用，不报错
    const noGl = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    observe(noGl);
    await noGl.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === "webgl2" || type === "webgl") return null;
        return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    const noGlPage = await noGl.newPage();
    await noGlPage.goto(`${site}/login`, { waitUntil: "networkidle" });
    assert.equal(await noGlPage.locator(".login-scene").getAttribute("data-particles"), "fallback");
    assert(await noGlPage.locator(".login-backdrop").isVisible());
    await noGlPage.getByRole("button", { name: /^学生/ }).click();
    assert.equal(await noGlPage.getByLabel("账号", { exact: true }).inputValue(), "2023010001");
    console.log("PASS without WebGL the static backdrop is shown and the form still works");
    await noGl.close();

    assert.deepEqual(errors, [], "Browser exceptions or HTTP failures");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
