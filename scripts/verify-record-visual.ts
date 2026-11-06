/**
 * 教师端录制页「看得见的东西」验证（真浏览器 + 真像素）。
 *
 * 与 verify-record-page.ts 的分工：
 *  - 那个验的是**按钮逻辑**（点了之后状态有没有推进）；
 *  - 这个验的是**渲染结果**（画布上到底有没有画出东西、控件有没有互相压住）。
 *
 * 之所以要分开：按钮文案全对、状态机全对，画面却是一片黑，是真实发生过的事。
 * 只读文本的冒烟脚本对此完全无感。
 *
 * 探测点：
 *  1. 各 <canvas> 的尺寸、非透明像素占比、骨架特征色占比（0% = 没画出东西）；
 *  2. 顶部悬浮控件两两之间是否重叠（只算真正在最上层的，被盖住的不算）；
 *  3. 每个阶段的截图，供人眼复核；
 *  4. `--save 1` 时真点一次「保存模板」，把录制→回放→入库走完。
 *
 * 运行：
 *   npx tsx scripts/verify-record-visual.ts --site http://localhost:3000 \
 *     --uid <User.id> --cam scripts/.fake-cam.y4m --save 1
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { DOM_PROBE_JS, reportProbe, type ProbeResult } from "./lib/dom-probe";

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
const UID = arg("uid", "cmvj5w38e0001w080bqa56l7s");
const NAME = arg("name", "张伟");
/** 假摄像头素材（make-fake-cam.ts 生成的 Y4M）。不给就是那个没人形的彩色扇形 */
// Chrome 按自己的工作目录解析相对路径，必须转绝对路径，否则假摄像头静默失败
const CAM = arg("cam", "") ? path.resolve(arg("cam", "")) : "";
/** 回放阶段是否真的点「保存模板」入库 */
const SAVE = arg("save", "0") === "1";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** 结论性步骤，最后统一打印 */
const steps: Array<{ name: string; ok: boolean; note: string }> = [];

function mintToken(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid: UID, role: "TEACHER", name: NAME, iat: now, exp: now + 3600 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要环境变量 AUTH_SECRET");
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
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
  console.log(CAM ? `假摄像头素材：${CAM}` : "假摄像头：默认彩色扇形（画面里没有人，检不出关键点）");

  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["camera"],
    deviceScaleFactor: 1,
  });
  const host = new URL(SITE).hostname;
  await ctx.addCookies([
    {
      name: "fc_session",
      value: mintToken(secret),
      domain: host,
      path: "/",
      httpOnly: true,
      secure: SITE.startsWith("https"),
      sameSite: "Lax",
    },
  ]);

  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });

  const text = async () => (await page.locator("body").innerText().catch(() => "")).replace(/\n{2,}/g, "\n");
  const probe = async () => (await page.evaluate(DOM_PROBE_JS)) as ProbeResult;
  const shot = async (name: string) => {
    await page.screenshot({ path: `scripts/.visual-${name}.png`, fullPage: false });
    console.log(`  截图：scripts/.visual-${name}.png`);
  };

  try {
    const res = await page.goto(`${SITE}/teacher/aerobics/record`, { waitUntil: "networkidle", timeout: 60_000 });
    console.log(`/teacher/aerobics/record → HTTP ${res?.status()}`);
    await page.waitForTimeout(2500);

    reportProbe("① 初始（未开摄像头）", await probe());
    await shot("1-idle");

    const openBtn = page.getByRole("button", { name: /打开摄像头/ }).first();
    await openBtn.waitFor({ state: "visible", timeout: 30_000 });
    for (let i = 0; i < 4; i += 1) {
      await openBtn.click({ timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(2000);
      if (/开始录制|姿态模型加载中|重新打开摄像头/.test(await text())) break;
    }

    const startBtn = page.getByRole("button", { name: /^开始录制$/ }).first();
    const dl = Date.now() + 150_000;
    let ready = false;
    while (Date.now() < dl) {
      if ((await startBtn.count()) > 0 && (await startBtn.isEnabled())) {
        ready = true;
        break;
      }
      await page.waitForTimeout(1500);
    }
    await page.waitForTimeout(1500);
    const pReady = await probe();
    reportProbe(`② 摄像头 + 模型就绪（${ready ? "可开录" : "未就绪"}）`, pReady);
    await shot("2-ready");
    steps.push({
      name: "摄像头就绪，主画布画出蒙皮骨架",
      ok: pReady.canvases.some((c) => c.main && c.blue > 0),
      note: pReady.canvases.map((c) => `#${c.i}${c.main ? "主" : "窗"} 骨架色${c.blue}`).join(" / "),
    });
    steps.push({
      name: "右上角骨架小窗有内容",
      ok: pReady.canvases.some((c) => !c.main && c.blue > 0),
      note: "",
    });
    steps.push({
      name: "顶部控件无重叠",
      ok: pReady.overlaps.length === 0,
      note: pReady.overlaps.map((o) => `${o.a}×${o.b}`).join(" / "),
    });

    if (!ready) {
      console.log(`\n--- 页面文本 ---\n${(await text()).slice(0, 600)}`);
      console.log(`\n--- 控制台 ---`);
      for (const e of errors.slice(-10)) console.log("  " + e);
      throw new Error("模型没就绪，后面的步骤跑不了");
    }

    await startBtn.click();
    await page.waitForTimeout(1000);
    reportProbe("③ 倒计时", await probe());
    await shot("3-countdown");

    const dl2 = Date.now() + 25_000;
    let recording = false;
    while (Date.now() < dl2) {
      if (/结束录制/.test(await text())) {
        recording = true;
        break;
      }
      await page.waitForTimeout(600);
    }
    if (!recording) throw new Error("倒计时结束后没进入录制");
    await page.waitForTimeout(4000);
    reportProbe("④ 录制中", await probe());
    await shot("4-recording");

    await page.getByRole("button", { name: /结束录制/ }).first().click();
    await page.waitForTimeout(2500);
    // 录到示范视频时回放默认显示真人；骨架断言前切到骨架视图
    const t4 = await text();
    steps.push({
      name: "同步录到了示范视频",
      ok: /示范视频 (MP4|WebM)/.test(t4),
      note: t4.match(/示范视频 [^，。]+，[\d.]+MB/)?.[0] ?? "未录到",
    });
    const skelRadio = page.getByRole("radio", { name: "骨架" }).first();
    if ((await skelRadio.count()) > 0) {
      await skelRadio.click();
      await page.waitForTimeout(600);
    }
    const pPrev = await probe();
    reportProbe("⑤ 回放 + 分段编辑", pPrev);
    await shot("5-preview");
    steps.push({
      name: "回放页能画出模板骨架",
      ok: pPrev.canvases.some((c) => c.ink > 0 && c.blue > 0),
      note: pPrev.canvases.map((c) => `#${c.i} 骨架色${c.blue}`).join(" / "),
    });
    steps.push({
      name: "回放页顶栏不压表单",
      ok: pPrev.overlaps.length === 0,
      note: pPrev.overlaps.map((o) => `${o.a}×${o.b}`).join(" / "),
    });

    const t5 = await text();
    console.log(
      `\n回放阶段文本：${/确认并保存/.test(t5) ? "有保存表单" : "缺保存表单"} / ${
        /共 \d+ 段/.test(t5) ? t5.match(/共 \d+ 段[^\n]*/)?.[0] : "缺分段信息"
      }`
    );

    /* ⑦ 分段编辑：点时间轴跳到 40%，加一个分界点，段数应从 4 变 5 */
    const before = (await text()).match(/共 (\d+) 段/)?.[1] ?? "";
    const timeline = page.locator("div.relative.h-9.w-full.cursor-pointer").first();
    if ((await timeline.count()) > 0) {
      const box = await timeline.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
        await page.waitForTimeout(400);
      }
      const cutBtn = page.getByRole("button", { name: /处分段/ }).first();
      const hasCutBtn = (await cutBtn.count()) > 0;
      if (hasCutBtn) await cutBtn.click();
      await page.waitForTimeout(600);
      const after = (await text()).match(/共 (\d+) 段/)?.[1] ?? "";
      const manual = /已手动分段/.test(await text());
      // 语义是「有分界点就按分界点切」：1 个分界点 = 2 段。
      // 不加分界点时才是默认均分 4 段，所以 4 → 2 是对的，不是变少了
      steps.push({
        name: "时间轴点一下能加分界点（1 个分界点 = 2 段）",
        ok: after === "2" && manual,
        note: `${before || "?"} 段 → ${after || "?"} 段${manual ? "（已手动分段）" : ""}`,
      });
      await shot("5b-cut");
    } else {
      steps.push({ name: "时间轴点一下能加分界点", ok: false, note: "找不到时间轴" });
    }

    if (SAVE) {
      const stamp = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, "");
      await page.locator("#routine-name").fill(`冒烟模板 ${stamp}`);
      await page.getByRole("button", { name: /保存模板/ }).click();

      const dl3 = Date.now() + 120_000;
      let saved = false;
      while (Date.now() < dl3) {
        if (/\/teacher\/aerobics\/[a-z0-9]{20,}/i.test(page.url())) {
          saved = true;
          break;
        }
        await page.waitForTimeout(800);
      }
      const id = page.url().match(/\/teacher\/aerobics\/([a-z0-9]+)/i)?.[1] ?? "";
      console.log(`\n⑥ 保存模板：${saved ? `成功 → ${page.url().replace(SITE, "")}` : "失败"}`);
      if (saved) console.log(`   学生端入口：${SITE}/me/aerobics/${id}`);
      steps.push({ name: "保存模板并上传示范视频后跳到详情页", ok: saved, note: id });
      if (saved) {
        const head = await page.request.fetch(`${SITE}/api/aerobics/routines/${id}/video`, { method: "HEAD" });
        steps.push({
          name: "示范视频可回读（HEAD 200）",
          ok: head.status() === 200 && /^video\//.test(head.headers()["content-type"] ?? ""),
          note: `${head.status()} ${head.headers()["content-type"]} ${head.headers()["content-length"]}B`,
        });
        console.log(`ROUTINE_ID=${id}`);
      }
      await shot("6-saved");
    }

    const bad = errors.filter((e) => !/404/.test(e));
    if (bad.length) {
      console.log("\n控制台错误：");
      for (const e of bad.slice(0, 8)) console.log("  " + e);
    }

    if (steps.length) {
      console.log("\n=== 步骤 ===");
      for (const s of steps) console.log(`  ${s.ok ? "✓" : "✗"} ${s.name}${s.note ? `　${s.note}` : ""}`);
      const failed = steps.filter((s) => !s.ok);
      console.log(`\n结论：${failed.length === 0 ? "全部通过" : `${failed.length} 步未通过`}`);
      if (failed.length) process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
