/**
 * 学生训练页「画中画互换」验证（真浏览器 + 真像素）。
 *
 * 验的是用户明确提出的那条交互：
 *   「点击一下可以切换全屏的是学生自己的视频还是老师录制时候的骨架图，
 *     就像是微信视频聊天时候的逻辑一样」
 *
 * 判据不能只看文案。文案说「点击放大」不代表点击真的生效，
 * 真正要确认的是**两个画布的几何位置互换了**：
 *   - 状态 A：学生摄像头铺满视口，参照骨架是右上角小窗；
 *   - 点一下 → 状态 B：参照骨架铺满视口，学生摄像头缩成小窗；
 *   - 再点一下 → 回到状态 A。
 * 所以直接读每个 <canvas> 的 boundingRect，看谁是「主画面」。
 *
 * 另外顺带确认两个画布都在真的出图（墨迹 / 骨架色占比 > 0），
 * 否则「互换了」也只是两个空白框互换位置。
 *
 * 运行：
 *   npx tsx scripts/verify-training-visual.ts --site http://localhost:3000 \
 *     --uid <User.id> --sid <Student.id> --routine <routineId> --cam scripts/.fake-cam.y4m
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
const UID = arg("uid", "");
const SID = arg("sid", "");
const NAME = arg("name", "测试学生");
const ROUTINE = arg("routine", "");
// Chrome 按自己的工作目录解析相对路径，必须转绝对路径，否则假摄像头静默失败
const CAM = arg("cam", "") ? path.resolve(arg("cam", "")) : "";
/** 是否继续跑一遍「开始训练 → 结束并评分」 */
const TRAIN = arg("train", "0") === "1";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

function mintToken(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid: UID, role: "STUDENT", name: NAME, sid: SID, iat: now, exp: now + 3600 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

const steps: Array<{ name: string; ok: boolean; note: string }> = [];

async function main() {
  const secret = (process.env.AUTH_SECRET ?? "").trim();
  if (secret.length < 16) throw new Error("需要环境变量 AUTH_SECRET");
  if (!UID || !SID) throw new Error("需要 --uid 与 --sid");
  if (!ROUTINE) throw new Error("需要 --routine（套路 id）");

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
  console.log(CAM ? `假摄像头素材：${CAM}` : "假摄像头：默认彩色扇形（画面里没有人）");

  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ["camera"],
    deviceScaleFactor: 1,
  });
  await ctx.addCookies([
    {
      name: "fc_session",
      value: mintToken(secret),
      domain: new URL(SITE).hostname,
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
  const shot = async (n: string) => {
    await page.screenshot({ path: `scripts/.visual-${n}.png`, fullPage: false });
    console.log(`  截图：scripts/.visual-${n}.png`);
  };
  /** 主画面是第几号画布；没有或多于一个都算异常 */
  const mainIndex = (p: ProbeResult): number => {
    const mains = p.canvases.filter((c) => c.main);
    return mains.length === 1 ? mains[0].i : -1;
  };

  try {
    const res = await page.goto(`${SITE}/me/aerobics/${ROUTINE}`, { waitUntil: "networkidle", timeout: 60_000 });
    console.log(`/me/aerobics/${ROUTINE} → HTTP ${res?.status()}`);

    // 有示范视频的套路默认显示真人（画布为空），本脚本验的是画布，先切到骨架视图
    const skel = page.getByRole("radio", { name: "骨架" }).first();
    if ((await skel.count()) > 0 && !(await skel.getAttribute("aria-checked").then((v) => v === "true"))) {
      await skel.click();
      await page.waitForTimeout(400);
    }

    const body0 = await text();
    if (!/打开摄像头/.test(body0)) {
      console.log(`\n--- 页面文本 ---\n${body0.slice(0, 500)}`);
      throw new Error("训练页没有出现「打开摄像头」，可能是模板状态或权限问题");
    }

    const openBtn = page.getByRole("button", { name: /打开摄像头/ }).first();
    await openBtn.waitFor({ state: "visible", timeout: 30_000 });
    for (let i = 0; i < 4; i += 1) {
      await openBtn.click({ timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(2000);
      if (/开始训练|摄像头准备中/.test(await text())) break;
    }

    const startBtn = page.getByRole("button", { name: /开始训练/ }).first();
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
    steps.push({ name: "摄像头就绪，「开始训练」可点", ok: ready, note: "" });

    // 模板是进页面就异步预取的，先等它真的画出来再断言，
    // 否则测到的是「网络快慢」，不是「渲染有没有问题」
    const dlT = Date.now() + 40_000;
    let painted = false;
    while (Date.now() < dlT) {
      const p = await probe();
      if (p.canvases.length >= 2 && p.canvases.every((c) => c.ink > 0)) {
        painted = true;
        break;
      }
      await page.waitForTimeout(800);
    }
    steps.push({
      name: "模板预取完成，两个画布都在出图",
      ok: painted,
      note: painted ? "" : "等到超时仍有画布是空白",
    });

    /* ── 状态 A：学生自己占主画面 ── */
    const a = await probe();
    reportProbe("A 初始（学生主画面 / 参照小窗）", a);
    await shot("train-A");
    const mainA = mainIndex(a);
    steps.push({
      name: "状态 A：恰好一个画布铺满视口",
      ok: mainA >= 0,
      note: mainA < 0 ? "主画面数量异常" : `主画面=画布#${mainA}`,
    });
    steps.push({
      name: "状态 A：两个画布都在出图",
      ok: a.canvases.length >= 2 && a.canvases.every((c) => c.ink > 0),
      note: a.canvases.map((c) => `#${c.i} 墨迹${c.ink > 0 ? "有" : "无"}`).join(" / "),
    });

    /* ── 点小窗 → 状态 B ── */
    const pipRef = page.getByText("标准动作（点击放大）").first();
    const hasPip = (await pipRef.count()) > 0;
    steps.push({ name: "状态 A：小窗有「点击放大」提示", ok: hasPip, note: "" });

    if (hasPip) {
      // 提示文字是 pointer-events-none，force 让它按坐标点击，事件落到下面的图层 div 上
      await pipRef.click({ force: true });
      await page.waitForTimeout(1200);

      const b = await probe();
      reportProbe("B 点击小窗后（参照主画面 / 学生小窗）", b);
      await shot("train-B");
      const mainB = mainIndex(b);
      steps.push({
        name: "点击后主画面换成另一个画布",
        ok: mainB >= 0 && mainB !== mainA,
        note: mainB < 0 ? "主画面数量异常" : `主画面=画布#${mainB}（原 #${mainA}）`,
      });
      steps.push({
        name: "状态 B：学生小窗仍在出图（没被卸载）",
        ok: b.canvases.every((c) => c.ink > 0),
        note: b.canvases.map((c) => `#${c.i} 墨迹${c.ink > 0 ? "有" : "无"}`).join(" / "),
      });

      /* ── 再点一次 → 回到状态 A ── */
      const pipStu = page.getByText("你（点击放大）").first();
      if ((await pipStu.count()) > 0) {
        await pipStu.click({ force: true });

        /**
         * 切回之后**轮询**，不要固定 sleep 一个值。
         * 换位置会重置画布尺寸，而重置会把画布清空，得等下一帧重绘。
         * 固定 sleep 会把这个时序问题误判成「渲染坏了」——或者反过来，
         * 睡太久掩盖了真正的卡死。轮询能同时看出「多久画出来」和「根本没画」。
         */
        const t0 = Date.now();
        let c = await probe();
        while (Date.now() - t0 < 6000) {
          if (c.canvases.length >= 2 && c.canvases.every((x) => x.ink > 0)) break;
          await page.waitForTimeout(300);
          c = await probe();
        }
        const waited = Date.now() - t0;

        // 再采一次，比较签名：相同 = 动画停住了，不同 = 在正常播放
        await page.waitForTimeout(400);
        const c2 = await probe();
        const frozen = c.canvases.every((x, k) => x.sig === (c2.canvases[k]?.sig ?? -1));

        reportProbe(`C 再点一次（切回学生主画面，等了 ${waited}ms）`, c);
        await shot("train-C");
        const mainC = mainIndex(c);
        steps.push({
          name: "再点一次能切回学生主画面",
          ok: mainC === mainA,
          note: `主画面=画布#${mainC}`,
        });
        steps.push({
          name: "切回后两个画布都重新画出内容",
          ok: c.canvases.every((x) => x.ink > 0),
          note: `${waited}ms 内出图${frozen ? "（但画面冻结）" : ""}`,
        });
      } else {
        steps.push({ name: "学生小窗有「点击放大」提示", ok: false, note: "找不到提示文字" });
      }
    }

    /* ── 可选：真跑一遍训练 ── */
    if (TRAIN && ready) {
      await startBtn.click();
      const dl2 = Date.now() + 30_000;
      let running = false;
      while (Date.now() < dl2) {
        if (/结束训练并评分/.test(await text())) {
          running = true;
          break;
        }
        await page.waitForTimeout(700);
      }
      steps.push({ name: "倒计时后进入训练中", ok: running, note: "" });

      if (running) {
        // 模板只有几秒，训练会到时长自动收尾；手动结束按钮可能已经消失了，
        // 所以这里不是「点按钮」而是「有按钮就点，没按钮就等报告」
        await page.waitForTimeout(2000);
        await shot("train-running");
        const stopBtn = page.getByRole("button", { name: /结束训练并评分/ }).first();
        if ((await stopBtn.count()) > 0) {
          await stopBtn.click({ timeout: 10_000 }).catch(() => {});
        }
        const dl3 = Date.now() + 90_000;
        let scored = false;
        while (Date.now() < dl3) {
          const t = await text();
          if (/总分|姿态|幅度|协调/.test(t)) {
            scored = true;
            break;
          }
          await page.waitForTimeout(1500);
        }
        steps.push({ name: "结束训练后出评分报告", ok: scored, note: "" });
        await shot("train-report");
        if (scored) {
          const t = await text();
          const total = t.match(/总分[^\n]{0,20}/)?.[0] ?? "";
          console.log(`\n评分报告：${total}`);
        }
      }
    }

    console.log("\n=== 步骤 ===");
    for (const s of steps) console.log(`  ${s.ok ? "✓" : "✗"} ${s.name}${s.note ? `　${s.note}` : ""}`);
    const failed = steps.filter((s) => !s.ok);
    console.log(`\n结论：${failed.length === 0 ? "画中画互换与画面渲染均正常" : `${failed.length} 步未通过`}`);

    const bad = errors.filter((e) => !/404/.test(e));
    if (bad.length) {
      console.log("\n控制台错误：");
      for (const e of bad.slice(0, 8)) console.log("  " + e);
    }
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
