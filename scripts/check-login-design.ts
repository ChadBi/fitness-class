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
  const browser = await chromium.launch({ executablePath, headless: true });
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

    await page.waitForTimeout(1100);
    const dynamicStrokes = page.locator(".login-track-svg-dark [data-trail-length]");
    const offsets = () => dynamicStrokes.evaluateAll((elements) => elements.map((element) => element.getAttribute("stroke-dashoffset")));
    const movingBefore = await offsets();
    await page.screenshot({ path: ".shots/login/motion-dark-before.png" });
    await page.waitForTimeout(450);
    assert.notDeepEqual(await offsets(), movingBefore, "SVG light packets should advance along the lanes");
    await page.screenshot({ path: ".shots/login/motion-dark-after.png" });
    console.log("PASS SVG lane light packets advance without moving the background image");

    await page.getByLabel("账号", { exact: true }).focus();
    assert.equal(await page.locator(".login-page").getAttribute("data-ambient-paused"), "false");
    const before = await offsets();
    await page.getByLabel("账号", { exact: true }).fill("13900000001");
    await page.waitForTimeout(200);
    assert.notDeepEqual(await offsets(), before, "Account input must not pause the light packets");
    const passwordBefore = await offsets();
    await page.getByLabel("密码", { exact: true }).fill("typing-test");
    await page.waitForTimeout(200);
    assert.notDeepEqual(await offsets(), passwordBefore, "Password input must not pause the light packets");
    await page.getByRole("button", { name: "切换到浅色" }).focus();
    assert.equal(await page.locator(".login-page").getAttribute("data-ambient-paused"), "false");
    console.log("PASS focusing and typing in both fields keeps ambient motion running");

    await page.getByRole("button", { name: "切换到浅色" }).click();
    await page.waitForTimeout(350);
    const lightStrokes = page.locator(".login-track-svg-light [data-trail-length]");
    const lightBefore = await lightStrokes.evaluateAll((elements) => elements.map((element) => element.getAttribute("stroke-dashoffset")));
    await page.screenshot({ path: ".shots/login/motion-light-before.png" });
    await page.waitForTimeout(450);
    assert.notDeepEqual(await lightStrokes.evaluateAll((elements) => elements.map((element) => element.getAttribute("stroke-dashoffset"))), lightBefore);
    await page.screenshot({ path: ".shots/login/motion-light-after.png" });
    console.log("PASS light-theme SVG packets also advance along the lanes");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(100);
    const staticBefore = await offsets();
    await page.waitForTimeout(150);
    assert.deepEqual(await offsets(), staticBefore);
    assert(await page.locator(".login-light-trail").isHidden());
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
    assert.deepEqual(errors, [], "Browser exceptions or HTTP failures");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
