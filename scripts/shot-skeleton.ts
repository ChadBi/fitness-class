/**
 * 骨架渲染截图验收（不启动 Next 服务）。
 *
 * 用 esbuild 把 src/lib/pose/draw.ts 打成 IIFE，注入 about:blank 页面，
 * 用写死的 3 组姿势 × 2 种画法 × 深/浅背景 + highlight 示例 + 非单位 transform 示例出图，
 * 并测 200 次绘制平均耗时；每张图在页面里统计蓝色像素占比并生成 ASCII 亮度图。
 *
 * 运行：npx tsx scripts/shot-skeleton.ts
 * 输出：.shots/skeleton/*.png、.shots/skeleton/ascii.txt
 */
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright-core";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = path.resolve(".shots/skeleton");
const W = 1280;
const H = 720;

type P3 = [number, number, number?, number?]; // x, y, z, visibility（像素坐标，1280×720）

interface PoseSpec {
  nose: P3; lEar: P3; rEar: P3;
  lSh: P3; rSh: P3; lEl: P3; rEl: P3; lWr: P3; rWr: P3;
  lHip: P3; rHip: P3; lKn: P3; rKn: P3; lAn: P3; rAn: P3;
  /** 脚尖朝向：+1 = 画面右，-1 = 画面左 */
  lFoot: number; rFoot: number;
}

interface Lm { x: number; y: number; z: number; visibility: number }

/** 由主关节推出 33 点：面部点围绕鼻子，手指沿前臂方向外延，脚跟/脚尖按朝向 */
function makePose(s: PoseSpec): Lm[] {
  const out: Lm[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.05 }));
  const put = (i: number, p: P3) => {
    out[i] = { x: p[0] / W, y: p[1] / H, z: p[2] ?? 0, visibility: p[3] ?? 0.95 };
  };
  const [nx, ny, nz] = s.nose;
  put(0, s.nose);
  put(1, [nx + 8, ny - 10, nz]); put(2, [nx + 14, ny - 11, nz]); put(3, [nx + 20, ny - 10, nz]);
  put(4, [nx - 8, ny - 10, nz]); put(5, [nx - 14, ny - 11, nz]); put(6, [nx - 20, ny - 10, nz]);
  put(7, s.lEar); put(8, s.rEar);
  put(9, [nx + 9, ny + 14, nz]); put(10, [nx - 9, ny + 14, nz]);
  put(11, s.lSh); put(12, s.rSh); put(13, s.lEl); put(14, s.rEl); put(15, s.lWr); put(16, s.rWr);
  put(23, s.lHip); put(24, s.rHip); put(25, s.lKn); put(26, s.rKn); put(27, s.lAn); put(28, s.rAn);
  const hand = (el: P3, wr: P3, pinky: number, index: number, thumb: number, side: number) => {
    let dx = wr[0] - el[0], dy = wr[1] - el[1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const px = -dy * side, py = dx * side;
    const z = wr[2] ?? 0, v = wr[3] ?? 0.95;
    put(pinky, [wr[0] + dx * 30 - px * 10, wr[1] + dy * 30 - py * 10, z, v * 0.9]);
    put(index, [wr[0] + dx * 36 + px * 8, wr[1] + dy * 36 + py * 8, z, v * 0.9]);
    put(thumb, [wr[0] + dx * 16 + px * 18, wr[1] + dy * 16 + py * 18, z, v * 0.85]);
  };
  hand(s.lEl, s.lWr, 17, 19, 21, 1);
  hand(s.rEl, s.rWr, 18, 20, 22, -1);
  const foot = (kn: P3, an: P3, heel: number, toe: number, dir: number) => {
    // 小腿方向向下为「下」，脚沿垂直于小腿的方向伸出
    let dx = an[0] - kn[0], dy = an[1] - kn[1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    let fx = -dy, fy = dx;
    if (fx * dir < 0) { fx = -fx; fy = -fy; }
    const z = an[2] ?? 0, v = an[3] ?? 0.95;
    put(heel, [an[0] + dx * 16 - fx * 14, an[1] + dy * 16 - fy * 14, z, v]);
    put(toe, [an[0] + dx * 22 + fx * 46, an[1] + dy * 22 + fy * 46, z, v]);
  };
  foot(s.lKn, s.lAn, 29, 31, s.lFoot);
  foot(s.rKn, s.rAn, 30, 32, s.rFoot);
  return out;
}
// 注意 MediaPipe 左右：非镜像画面里，人的左侧出现在画面右边（x 更大）
const POSES: Record<string, Lm[]> = {
  stand: makePose({
    nose: [640, 180], lEar: [668, 172], rEar: [612, 172],
    lSh: [705, 250], rSh: [575, 250], lEl: [725, 345], rEl: [555, 345], lWr: [740, 440], rWr: [540, 440],
    lHip: [687, 420], rHip: [593, 420], lKn: [695, 545], rKn: [585, 545], lAn: [700, 665], rAn: [580, 665],
    lFoot: 1, rFoot: -1,
  }),
  raiseLunge: makePose({
    nose: [600, 186], lEar: [628, 176], rEar: [572, 176],
    lSh: [665, 260], rSh: [535, 260], lEl: [705, 170], rEl: [495, 170], lWr: [725, 80], rWr: [470, 80],
    lHip: [645, 430], rHip: [555, 430], lKn: [760, 520], rKn: [480, 555],
    lAn: [770, 660], rAn: [410, 665, 0, 0.42], // 右踝可见性 0.42：验证渐隐
    lFoot: 1, rFoot: -1,
  }),
  sideKick: makePose({
    // 侧身：左侧靠近镜头（z 小），右侧远（z 大）；远耳不可见 → 头部走鼻子 + 单耳推算
    nose: [652, 182, -0.05], lEar: [612, 174, -0.1], rEar: [606, 172, 0.1, 0.2],
    lSh: [620, 250, -0.2], rSh: [602, 246, 0.2], lEl: [700, 300, -0.25], rEl: [530, 320, 0.25],
    lWr: [780, 290, -0.3], rWr: [480, 390, 0.3, 0.4],
    lHip: [600, 420, -0.15], rHip: [586, 418, 0.15], lKn: [720, 400, -0.2], rKn: [590, 545, 0.15],
    lAn: [840, 380, -0.2], rAn: [585, 665, 0.15],
    lFoot: -1, rFoot: 1,
  }),
};

const BG = { dark: "#0b1220", light: "#eef2f7" };

interface Shot {
  name: string; cw: number; ch: number; a: number; e: number; f: number;
  bg: string; pose: string; opts: Record<string, unknown>;
}

const shots: Shot[] = [];
for (const pose of Object.keys(POSES)) {
  for (const style of ["skin", "stick"]) {
    for (const bg of ["dark", "light"] as const) {
      shots.push({ name: `${pose}-${style}-${bg}`, cw: W, ch: H, a: 1, e: 0, f: 0, bg: BG[bg], pose, opts: { style } });
    }
  }
}
const HL = { left_knee: "bad", right_shoulder: "warn", left_hip: "warn" };
for (const style of ["skin", "stick"]) {
  shots.push({ name: `highlight-${style}-dark`, cw: W, ch: H, a: 1, e: 0, f: 0, bg: BG.dark, pose: "raiseLunge", opts: { style, highlight: HL, time: 225 } });
}
shots.push({ name: "highlight-skin-light-static", cw: W, ch: H, a: 1, e: 0, f: 0, bg: BG.light, pose: "raiseLunge", opts: { style: "skin", highlight: HL } });
// 非单位 transform（contain 留边 + 缩放）：验证尊重调用方 transform、离屏层按设备像素对齐
{
  const cw = 900, ch = 700, a = Math.min(cw / W, ch / H);
  shots.push({ name: "transform-sideKick-skin", cw, ch, a, e: (cw - W * a) / 2, f: (ch - H * a) / 2, bg: BG.dark, pose: "sideKick", opts: { style: "skin" } });
}
// 小画布（画中画）：尺度阈值随画布
shots.push({ name: "small-stand-skin", cw: 320, ch: 180, a: 0.25, e: 0, f: 0, bg: BG.dark, pose: "stand", opts: { style: "skin" } });
interface ShotResult { png: string; blue: number; ink: number; total: number; ascii: string }

/** 页面内执行：出图 + 统计蓝色像素（与 scripts/lib/dom-probe.ts 同口径）+ ASCII 墨迹图 */
function pageShot(arg: { shot: Shot; lms: Lm[]; W: number; H: number }): ShotResult {
  const { shot, lms } = arg;
  const SK = (window as unknown as { SK: typeof import("../src/lib/pose/draw") }).SK;
  const c = document.createElement("canvas");
  c.width = shot.cw;
  c.height = shot.ch;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = shot.bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(shot.a, 0, 0, shot.a, shot.e, shot.f);
  SK.drawSkeleton(ctx, lms as never, { width: arg.W, height: arg.H, ...(shot.opts as object) });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const bg = ctx.getImageData(0, 0, 1, 1).data;
  const cols = 72;
  const cell = c.width / cols;
  const rows = Math.round(c.height / (cell * 2));
  const grid = new Float64Array(cols * rows);
  let blue = 0, ink = 0;
  for (let y = 0; y < c.height; y += 1) {
    for (let x = 0; x < c.width; x += 1) {
      const p = (y * c.width + x) * 4;
      if (d[p + 3] > 40 && d[p + 2] > d[p] + 25 && d[p + 2] > 80) blue += 1;
      const diff = Math.abs(d[p] - bg[0]) + Math.abs(d[p + 1] - bg[1]) + Math.abs(d[p + 2] - bg[2]);
      if (diff > 90) {
        ink += 1;
        const gi = Math.min(rows - 1, Math.floor(y / (cell * 2))) * cols + Math.min(cols - 1, Math.floor(x / cell));
        grid[gi] += 1;
      }
    }
  }
  const ramp = " .:-=+*#%@";
  const per = cell * cell * 2;
  let ascii = "";
  for (let r = 0; r < rows; r += 1) {
    let line = "";
    for (let k = 0; k < cols; k += 1) {
      const v = grid[r * cols + k] / per;
      line += ramp[Math.min(ramp.length - 1, Math.round(v * (ramp.length - 1)))];
    }
    ascii += line.replace(/\s+$/, "") + "\n";
  }
  return { png: c.toDataURL("image/png"), blue, ink, total: c.width * c.height, ascii };
}
/**
 * 页面内执行：200 次绘制计时（1280×720，主画布复用，同一离屏层）。
 * callMs 只量 drawSkeleton 调用本身；flushMs 每次额外读 1 像素强制光栅化，更接近真实一帧成本。
 * 另做一次残影检查：先画姿势 A 再清屏画姿势 B，结果必须与直接画 B 一致（离屏层脏区清理正确）。
 */
function pageBench(arg: { a: Lm[]; b: Lm[]; W: number; H: number; style: string; glow: boolean }) {
  const SK = (window as unknown as { SK: typeof import("../src/lib/pose/draw") }).SK;
  const c = document.createElement("canvas");
  c.width = arg.W;
  c.height = arg.H;
  const ctx = c.getContext("2d")!;
  const opts = { width: arg.W, height: arg.H, style: arg.style as "skin" | "stick", glow: arg.glow };
  const frame = (lms: Lm[], t?: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    SK.drawSkeleton(ctx, lms as never, { ...opts, time: t });
  };
  for (let i = 0; i < 20; i += 1) frame(i % 2 ? arg.a : arg.b); // 预热
  let call = 0;
  for (let i = 0; i < 200; i += 1) {
    const t0 = performance.now();
    frame(i % 2 ? arg.a : arg.b, i * 16);
    call += performance.now() - t0;
  }
  // 每帧读 1 像素：强制同步光栅化，上限估计（含 GPU 回读开销）
  let flush = 0;
  for (let i = 0; i < 200; i += 1) {
    const t0 = performance.now();
    frame(i % 2 ? arg.a : arg.b, i * 16);
    ctx.getImageData(0, 0, 1, 1);
    flush += performance.now() - t0;
  }
  // 基线：同样清屏 + 回读，但不画骨架；flush − base ≈ 绘制真实成本
  let base = 0;
  for (let i = 0; i < 200; i += 1) {
    const t0 = performance.now();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillRect(i % 7, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    base += performance.now() - t0;
  }
  // 连画 200 帧最后读一次：吞吐量，更接近 rAF 里的真实摊销成本
  const tb = performance.now();
  for (let i = 0; i < 200; i += 1) frame(i % 2 ? arg.a : arg.b, i * 16);
  ctx.getImageData(0, 0, 1, 1);
  const batch = (performance.now() - tb) / 200;
  const stats = SK.skeletonDrawStats();
  // 残影检查
  frame(arg.a);
  frame(arg.b);
  const twice = ctx.getImageData(0, 0, c.width, c.height).data;
  const c2 = document.createElement("canvas");
  c2.width = arg.W;
  c2.height = arg.H;
  const ctx2 = c2.getContext("2d")!;
  SK.drawSkeleton(ctx2, arg.b as never, opts);
  const once = ctx2.getImageData(0, 0, c.width, c.height).data;
  let diff = 0;
  for (let i = 0; i < once.length; i += 4) if (Math.abs(once[i + 3] - twice[i + 3]) > 8) diff += 1;
  return { callMs: call / 200, flushMs: flush / 200, baseMs: base / 200, batchMs: batch, ghostPixels: diff, stats };
}
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const bundle = buildSync({
    entryPoints: [path.resolve("src/lib/pose/draw.ts")],
    bundle: true,
    format: "iife",
    globalName: "SK",
    platform: "browser",
    target: "es2020",
    write: false,
    // config.ts 读 process.env.NEXT_PUBLIC_*：浏览器里没有 process
    define: { "process.env": "{}" },
  }).outputFiles[0].text;

  // SHOT_CHROME_ARGS="--disable-gpu" 可对比纯软件光栅化下的耗时
  const extraArgs = (process.env.SHOT_CHROME_ARGS ?? "").split(/\s+/).filter(Boolean);
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: extraArgs });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.goto("about:blank");
    // tsx 编译时会给内部函数包 __name()，序列化进页面后需要一个同名空实现
    await page.addScriptTag({ content: "window.__name = (f) => f;" });
    await page.addScriptTag({ content: bundle });

    let asciiAll = "";
    const summary: string[] = [];
    for (const shot of shots) {
      const r = await page.evaluate(pageShot, { shot, lms: POSES[shot.pose], W, H });
      fs.writeFileSync(path.join(OUT, `${shot.name}.png`), Buffer.from(r.png.split(",")[1], "base64"));
      const bluePct = (r.blue / r.total) * 100;
      const inkPct = (r.ink / r.total) * 100;
      summary.push(`${shot.name.padEnd(30)} 墨迹 ${inkPct.toFixed(1).padStart(5)}%  蓝色 ${bluePct.toFixed(1).padStart(5)}%`);
      asciiAll += `=== ${shot.name}  ink ${inkPct.toFixed(1)}%  blue ${bluePct.toFixed(1)}%\n${r.ascii}\n`;
    }
    fs.writeFileSync(path.join(OUT, "ascii.txt"), asciiAll);
    console.log(summary.join("\n"));

    console.log("\n耗时（1280×720，200 次平均；call = 只量调用；flush = 每帧读 1 像素强制光栅化；batch = 连画 200 帧读一次）");
    for (const style of ["skin", "stick"]) {
      for (const glow of [true, false]) {
        const b = await page.evaluate(pageBench, {
          a: POSES.stand, b: POSES.raiseLunge, W, H, style, glow,
        });
        console.log(
          `  ${style.padEnd(5)} glow=${String(glow).padEnd(5)} call ${b.callMs.toFixed(2)}ms  flush ${b.flushMs.toFixed(2)}ms（空帧回读基线 ${b.baseMs.toFixed(2)}ms，净 ${(b.flushMs - b.baseMs).toFixed(2)}ms）  batch ${b.batchMs.toFixed(2)}ms` +
            `  内部均值 ${b.stats.avgMs.toFixed(2)}ms 自适应关柔光=${b.stats.glowSuspended}  残影像素 ${b.ghostPixels}`
        );
      }
    }
    console.log(`\n图片：${OUT}`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
