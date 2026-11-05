/**
 * 用真实视频跑一遍完整的姿态识别链路。
 *
 * 为什么需要这个：
 *   `test-pose.ts` 用的是合成关键点，只能证明公式对，证明不了
 *   「模型能不能加载、能不能在真实画面上检测到人、我们的归一化和角度在真实数据上是否合理」。
 *   这几件事必须用真实视频 + 真实浏览器 + 真实资源路径验证。
 *
 * 它做的事：
 *   1. 起一个本地静态服务器（serve 测试页 + MediaPipe SDK + 视频）
 *   2. 用系统 Chrome（Playwright 驱动）打开测试页
 *   3. 页面内从**线上真实 URL** 加载 wasm 与模型，对视频逐帧推理
 *   4. 把 33 点原始坐标回传，用项目自己的算法（normalize/angles）复核
 *
 * 注意：测试页与线上资源跨域，Chrome 启动时加了 --disable-web-security。
 *   生产环境是同源部署，不存在跨域；这里只是为了能在本地验证线上资源可用。
 *
 * 运行：
 *   npx tsx scripts/test-pose-video.ts
 *   npx tsx scripts/test-pose-video.ts --video "E:/path/to/x.mp4"
 *   npx tsx scripts/test-pose-video.ts --base http://localhost:3000   # 换成同源验证
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";
import { JOINT_DEFS } from "../src/lib/pose/angles";
import { computeJointAngles } from "../src/lib/pose/angles";
import { normalizeLandmarks } from "../src/lib/pose/normalize";
import { POSE_VISIBILITY_THRESHOLD } from "../src/lib/pose/config";
import type { PoseLandmarks } from "../src/lib/pose/types";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = 8791;

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

const DEFAULT_VIDEO = "E:/python/AIPE/AIPEdev/video/第一段.mp4";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const VIDEO = arg("video", DEFAULT_VIDEO);
const BASE = arg("base", "https://tice.chaina1.com").replace(/\/+$/, "");
const VERSION = arg("version", "1.1.1");
const MODEL = arg("model", "lite");
/** 从第几秒开始采样（默认 0） */
const START = Number(arg("start", "0"));
/** 采样多长（默认 12 秒；传 0 表示整段） */
const DUR = Number(arg("dur", "12"));
/** 每帧间隔秒数，默认 0.4（相当于 2.5Hz） */
const STEP = Number(arg("step", "0.4"));
/** 只 dump 这个关节的逐帧角度序列，便于核对角度是否符合画面 */
const DUMP_JOINT = arg("dump", "");

const WASM_URL = `${BASE}/pose/v${VERSION}/wasm`;
const MODEL_URL = `${BASE}/pose/v${VERSION}/models/pose_landmarker_${MODEL}.task`;

/* ─────────────────────────── 测试页 ─────────────────────────── */

const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>pose test</title></head>
<body>
<video id="v" muted playsinline preload="auto" crossorigin="anonymous"></video>
<script type="module">
import { FilesetResolver, PoseLandmarker } from "/vision_bundle.mjs";

const logs = [];
const log = (s) => { logs.push(s); console.log(s); };
const q = new URLSearchParams(location.search);
const WASM = q.get("wasm"), MODEL = q.get("model");
const START = Number(q.get("start") || 0);
const DUR = Number(q.get("dur") || 12);
const STEP = Number(q.get("step") || 0.4);

async function run() {
  try {
    const t0 = performance.now();
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const wasmMs = Math.round(performance.now() - t0);
    log("WASM_RESOLVED " + wasmMs);

    const t1 = performance.now();
    let lm = null, delegate = "GPU", gpuError = null;
    try {
      lm = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
        runningMode: "VIDEO", numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      });
    } catch (e) {
      gpuError = String(e && e.message || e);
      log("GPU_FAILED " + gpuError);
      delegate = "CPU";
      lm = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
        runningMode: "VIDEO", numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      });
    }
    const modelMs = Math.round(performance.now() - t1);
    log("MODEL_READY " + modelMs + " " + delegate);

    const v = document.getElementById("v");
    v.src = "/video.mp4";
    await new Promise((res, rej) => {
      v.onloadedmetadata = () => res();
      v.onerror = () => rej(new Error("video metadata failed"));
    });
    log("VIDEO " + v.videoWidth + "x" + v.videoHeight + " " + v.duration.toFixed(2));
    window.__video = { w: v.videoWidth, h: v.videoHeight, duration: v.duration };

    const dur = Math.min(v.duration - 0.2, START + (DUR > 0 ? DUR : v.duration));
    const step = STEP;
    const frames = [];

    for (let t = START; t <= dur; t += step) {
      v.currentTime = t;
      await new Promise((res) => { v.onseeked = () => res(); });

      const t2 = performance.now();
      let res = null, err = null;
      try {
        // MediaPipe 要求时间戳严格递增
        res = lm.detectForVideo(v, Math.round(t * 1000) + 1);
      } catch (e) {
        err = String(e && e.message || e);
      }
      const ms = performance.now() - t2;

      const lms = res && res.landmarks && res.landmarks[0];
      frames.push({
        t: +t.toFixed(2), ms: +ms.toFixed(1), err,
        w: v.videoWidth, h: v.videoHeight,
        lms: lms ? lms.map((p) => [p.x, p.y, p.z || 0, p.visibility == null ? 1 : p.visibility]) : null,
      });
    }

    window.__done = { ok: true, delegate, gpuError, wasmMs, modelMs, logs, frames };
  } catch (e) {
    window.__done = { ok: false, error: String(e && e.message || e), logs };
  }
}
run();
</script>
</body></html>`;

/* ─────────────────────── 静态服务器（支持 Range） ─────────────────────── */

function serveVideo(req: http.IncomingMessage, res: http.ServerResponse) {
  const size = fs.statSync(VIDEO).size;
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m?.[1] ? Number(m[1]) : 0;
    const end = m?.[2] ? Number(m[2]) : size - 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Type": "video/mp4",
    });
    fs.createReadStream(VIDEO, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    "Content-Length": size,
    "Accept-Ranges": "bytes",
    "Content-Type": "video/mp4",
  });
  fs.createReadStream(VIDEO).pipe(res);
}

function startServer(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

    if (url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(HTML);
      return;
    }
    if (url.pathname === "/vision_bundle.mjs") {
      const f = path.join(ROOT, "node_modules/@mediapipe/tasks-vision/vision_bundle.mjs");
      res.writeHead(200, { "Content-Type": "text/javascript" });
      fs.createReadStream(f).pipe(res);
      return;
    }
    if (url.pathname === "/video.mp4") {
      serveVideo(req, res);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

/* ─────────────────────────── 结果分析 ─────────────────────────── */

interface Frame {
  t: number;
  ms: number;
  err: string | null;
  w: number;
  h: number;
  lms: number[][] | null;
}

/** 页面回传的结果包 */
interface RunResult {
  ok: boolean;
  error?: string;
  delegate: string;
  gpuError: string | null;
  wasmMs: number;
  modelMs: number;
  logs?: string[];
  frames: Frame[];
}

function analyze(frames: Frame[]) {
  const detected = frames.filter((f) => f.lms);
  const anglesPerFrame: Array<Record<string, number>> = [];
  const series: Array<{ t: number; angles: Record<string, number> }> = [];

  for (const f of detected) {
    const pts = f.lms!.map(([x, y, z, v]) => ({ x, y, z, visibility: v }));
    const norm = normalizeLandmarks(pts as PoseLandmarks, f.w / f.h);
    if (!norm) continue;
    const angles = computeJointAngles(norm, POSE_VISIBILITY_THRESHOLD);
    anglesPerFrame.push(angles);
    series.push({ t: f.t, angles });
  }

  // 每个关节在整段视频里的活动范围（ROM = p90 − p10）
  const rom: Array<{ joint: string; label: string; min: number; max: number; rom: number }> = [];
  for (const def of JOINT_DEFS) {
    const vals = anglesPerFrame
      .map((a) => a[def.joint])
      .filter((v): v is number => typeof v === "number")
      .sort((a, b) => a - b);
    if (vals.length < 3) continue;
    const p = (q: number) => vals[Math.min(vals.length - 1, Math.floor(q * vals.length))];
    const min = p(0.1);
    const max = p(0.9);
    rom.push({ joint: def.joint, label: def.label, min, max, rom: max - min });
  }

  const ms = frames.map((f) => f.ms).sort((a, b) => a - b);
  return {
    detected: detected.length,
    total: frames.length,
    withAngles: anglesPerFrame.length,
    avgMs: ms.reduce((a, b) => a + b, 0) / (ms.length || 1),
    p95Ms: ms[Math.floor(ms.length * 0.95)] ?? 0,
    rom,
    series,
  };
}

/* ─────────────────────────── 主流程 ─────────────────────────── */

async function main() {
  if (!fs.existsSync(VIDEO)) {
    throw new Error(`视频不存在：${VIDEO}`);
  }
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge，请装一个或用 --exe 指定");

  console.log("姿态识别真实视频测试");
  console.log(`  视频    ${path.basename(VIDEO)}（${(fs.statSync(VIDEO).size / 1024 / 1024).toFixed(1)} MB）`);
  console.log(`  资源    ${BASE}`);
  console.log(`  模型    ${MODEL}`);
  console.log(`  浏览器  ${path.basename(exe)}`);
  console.log(`  采样    从 ${START}s 起，${DUR > 0 ? `持续 ${DUR}s` : "整段"}，每 ${STEP}s 一帧\n`);

  const server = await startServer();
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    // 测试页在 localhost，资源在线上，跨域；生产是同源，不需要这些参数
    args: ["--disable-web-security", "--autoplay-policy=no-user-gesture-required"],
  });

  try {
    const page = await browser.newPage();
    const consoleLines: string[] = [];
    page.on("console", (m) => consoleLines.push(m.text()));
    page.on("pageerror", (e) => consoleLines.push(`PAGEERROR ${e.message}`));

    const url = `http://localhost:${PORT}/?wasm=${encodeURIComponent(WASM_URL)}&model=${encodeURIComponent(MODEL_URL)}&start=${START}&dur=${DUR}&step=${STEP}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });

    await page.waitForFunction("window.__done !== undefined", null, { timeout: 180_000 });
    const r = (await page.evaluate("window.__done")) as RunResult;

    if (!r.ok) {
      console.error(`\n失败：${r.error}`);
      console.error("控制台：");
      for (const l of r.logs ?? consoleLines) console.error("  " + l);
      process.exitCode = 1;
      return;
    }

    const a = analyze(r.frames);

    console.log("=== 加载 ===");
    console.log(`  wasm 解析   ${r.wasmMs} ms`);
    console.log(`  模型创建    ${r.modelMs} ms（delegate=${r.delegate}${r.gpuError ? "，GPU 失败已回退" : ""}）`);
    console.log(`  视频尺寸    ${r.frames[0]?.w}×${r.frames[0]?.h}`);
    const vd = (await page.evaluate("window.__video")) as { duration: number } | null;
    if (vd) console.log(`  视频时长    ${Number(vd.duration).toFixed(1)} s`);

    console.log("\n=== 推理 ===");
    console.log(`  采样帧数    ${a.total}（每 ${STEP} 秒一帧）`);
    console.log(`  检测到人    ${a.detected}/${a.total}`);
    console.log(`  能算出关节  ${a.withAngles}/${a.total}`);
    console.log(`  单帧耗时    平均 ${a.avgMs.toFixed(1)} ms · p95 ${a.p95Ms.toFixed(1)} ms`);
    const fps = 1000 / (a.avgMs || 1);
    console.log(`  等效帧率    ${fps.toFixed(1)} fps（${fps >= 15 ? "够用" : "偏低，考虑降采样"}）`);

    if (a.rom.length) {
      console.log("\n=== 关节活动范围（整段视频，p10–p90）===");
      for (const j of a.rom.sort((x, y) => y.rom - x.rom)) {
        console.log(`  ${j.label.padEnd(4, "　")} ${j.min.toFixed(0).padStart(4)}° – ${j.max.toFixed(0).padStart(4)}°   幅度 ${j.rom.toFixed(0).padStart(3)}°`);
      }
      const avgRom = a.rom.reduce((s, j) => s + j.rom, 0) / a.rom.length;
      console.log(`\n  平均幅度 ${avgRom.toFixed(0)}°（模板 ROM 低于 10° 的关节不参与幅度评分）`);
    }

    if (DUMP_JOINT) {
      const label = JOINT_DEFS.find((d) => d.joint === DUMP_JOINT)?.label ?? DUMP_JOINT;
      console.log(`\n=== ${label}（${DUMP_JOINT}）逐帧角度 ===`);
      const vals = a.series.map((s) => s.angles[DUMP_JOINT]);
      const line = a.series
        .map((s, i) => (typeof vals[i] === "number" ? vals[i]!.toFixed(0) : "-"))
        .join(" ");
      console.log(`  ${line}`);
    }

    const errs = (r.frames as Frame[]).filter((f) => f.err);
    if (errs.length) {
      console.log(`\n=== 推理异常 ${errs.length} 帧 ===`);
      for (const e of errs.slice(0, 3)) console.log(`  t=${e.t}s ${e.err}`);
    }

    console.log(`\n结论：${a.detected > 0 ? "链路可用" : "未检测到人体，检查视频画面"}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(`\n失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
