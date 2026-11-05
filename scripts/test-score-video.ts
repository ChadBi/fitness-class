/**
 * 用两段真实视频跑完整的评分链路：模板 vs 学生 → 分数。
 *
 * 为什么需要这个：
 *   `test-pose.ts` 用合成关键点证明公式对，`test-pose-video.ts` 证明真实视频能识别，
 *   但两者都没有回答最关键的问题——**这套评分能不能把「做得好」和「做得差」分开**。
 *   只有拿标准示范当模板、拿错误学生当应试，跑一遍真正的 scoreSession，
 *   看到维度分和总分有合理差距，才算这条链路可用。
 *
 * 它做的事：
 *   1. 起本地服务器 serve 两段视频 + MediaPipe SDK
 *   2. 系统 Chrome 里从**线上真实 URL** 加载 wasm 与模型
 *   3. 两段视频各自按固定频率（默认 6Hz，与评分频率一致）采样推理
 *   4. 回传 33 点，本地用项目自己的 normalize → resample → extractFeatures → scoreSession
 *
 * 运行：
 *   npx tsx scripts/test-score-video.ts
 *   npx tsx scripts/test-score-video.ts --tpl "标准.mp4" --stu "错误.mp4"
 *   npx tsx scripts/test-score-video.ts --tpl x.mp4 --stu x.mp4    # 自比对，应接近满分
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";
import { JOINT_MAP } from "../src/lib/pose/angles";
import { extractFeatures } from "../src/lib/pose/features";
import { normalizeLandmarks } from "../src/lib/pose/normalize";
import { resampleNormFrames, type NormFrame } from "../src/lib/pose/resample";
import { scoreSession } from "../src/lib/pose/score";
import { buildSegments } from "../src/lib/pose/template";
import { experimentalBand, SCORING_CONFIG } from "../src/lib/pose/scoring-config";
import type { Landmark, PoseLandmarks } from "../src/lib/pose/types";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = 8792;

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

const VIDEO_DIR = "E:/python/AIPE/AIPEdev/video";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const TPL_VIDEO = arg("tpl", path.join(VIDEO_DIR, "标准teas.mp4"));
const STU_VIDEO = arg("stu", path.join(VIDEO_DIR, "错误stu1.mp4"));
const BASE = arg("base", "https://tice.chaina1.com").replace(/\/+$/, "");
const VERSION = arg("version", "1.1.1");
const MODEL = arg("model", "lite");
/** 采样频率，默认 6Hz——与评分频率一致，避免二次插值引入误差 */
const FPS = Number(arg("fps", "6"));
/** 每段视频最多处理多少秒（0 = 整段），防止误传长视频跑太久 */
const MAX_DUR = Number(arg("maxdur", "0"));

const WASM_URL = `${BASE}/pose/v${VERSION}/wasm`;
const MODEL_URL = `${BASE}/pose/v${VERSION}/models/pose_landmarker_${MODEL}.task`;

/* ─────────────────────────── 测试页 ─────────────────────────── */

const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>score test</title></head>
<body>
<script type="module">
import { FilesetResolver, PoseLandmarker } from "/vision_bundle.mjs";

const q = new URLSearchParams(location.search);
const WASM = q.get("wasm"), MODEL = q.get("model");
const FPS = Number(q.get("fps") || 6);
const MAX_DUR = Number(q.get("maxdur") || 0);
const step = 1 / FPS;

async function makeLandmarker(fileset) {
  try {
    const lm = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
      runningMode: "VIDEO", numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    });
    return { lm, delegate: "GPU", err: null };
  } catch (e) {
    const lm = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
      runningMode: "VIDEO", numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputSegmentationMasks: false,
    });
    return { lm, delegate: "CPU", err: String(e && e.message || e) };
  }
}

async function sample(lm, src) {
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  v.src = src;
  await new Promise((res, rej) => {
    v.onloadedmetadata = () => res();
    v.onerror = () => rej(new Error("video load failed: " + src));
  });

  const limit = MAX_DUR > 0 ? Math.min(v.duration, MAX_DUR) : v.duration;
  const frames = [];
  for (let k = 0; k * step < limit - 0.02; k += 1) {
    const t = k * step;
    v.currentTime = t;
    await new Promise((res) => { v.onseeked = () => res(); });

    let lms = null, err = null;
    try {
      // 时间戳必须严格递增；用毫秒取整 + 1 防止 6Hz 下浮点抖动导致相等
      const r = lm.detectForVideo(v, Math.round(t * 1000) + 1);
      lms = r && r.landmarks && r.landmarks[0];
    } catch (e) {
      err = String(e && e.message || e);
    }
    frames.push({
      t: +t.toFixed(4), err,
      lms: lms ? lms.map((p) => [p.x, p.y, p.z || 0, p.visibility == null ? 1 : p.visibility]) : null,
    });
  }

  return {
    w: v.videoWidth, h: v.videoHeight,
    duration: v.duration, sampled: limit,
    frames,
  };
}

async function run() {
  try {
    const t0 = performance.now();
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const wasmMs = Math.round(performance.now() - t0);

    const t1 = performance.now();
    const a = await makeLandmarker(fileset);
    const modelMs = Math.round(performance.now() - t1);

    // VIDEO 模式内部维护跟踪状态，时间戳必须全程递增。
    // 第二段视频从 0 重新开始，复用同一个实例会让跟踪器判定「时间倒退」而全部丢弃，
    // 所以每段视频都用一个新实例（代价约 1s 建模型）。
    const tpl = await sample(a.lm, "/tpl.mp4");
    a.lm.close();
    const b = await makeLandmarker(fileset);
    const stu = await sample(b.lm, "/stu.mp4");
    b.lm.close();

    window.__done = {
      ok: true, wasmMs, modelMs,
      delegate: a.delegate, gpuError: a.err || b.err,
      tpl, stu,
    };
  } catch (e) {
    window.__done = { ok: false, error: String(e && e.message || e) };
  }
}
run();
</script>
</body></html>`;

/* ─────────────────────── 静态服务器（支持 Range） ─────────────────────── */

function serveFile(file: string, req: http.IncomingMessage, res: http.ServerResponse) {
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const size = fs.statSync(file).size;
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
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    "Content-Length": size,
    "Accept-Ranges": "bytes",
    "Content-Type": "video/mp4",
  });
  fs.createReadStream(file).pipe(res);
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
    if (url.pathname === "/tpl.mp4") return serveFile(TPL_VIDEO, req, res);
    if (url.pathname === "/stu.mp4") return serveFile(STU_VIDEO, req, res);

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

/* ─────────────────────────── 结果分析 ─────────────────────────── */

interface RawFrame {
  t: number;
  err: string | null;
  lms: number[][] | null;
}

interface Sample {
  w: number;
  h: number;
  duration: number;
  sampled: number;
  frames: RawFrame[];
}

/** 原始帧 → 归一化帧序列（时间轴用毫秒） */
function toNormFrames(s: Sample): NormFrame[] {
  const aspect = s.w / s.h;
  return s.frames.map((f) => ({
    t: Math.round(f.t * 1000),
    pts: f.lms
      ? normalizeLandmarks(
          f.lms.map(([x, y, z, v]) => ({ x, y, z, visibility: v })) as PoseLandmarks,
          aspect
        )
      : null,
  }));
}

function detectRate(s: Sample): number {
  const n = s.frames.filter((f) => f.lms).length;
  return s.frames.length > 0 ? n / s.frames.length : 0;
}

/** 页面回传的结果包 */
interface RunResult {
  ok: boolean;
  error?: string;
  wasmMs: number;
  modelMs: number;
  delegate: string;
  gpuError: string | null;
  tpl: Sample;
  stu: Sample;
}

/* ─────────────────────────── 主流程 ─────────────────────────── */

async function main() {
  for (const [name, p] of [["模板", TPL_VIDEO], ["学生", STU_VIDEO]] as const) {
    if (!fs.existsSync(p)) throw new Error(`${name}视频不存在：${p}`);
  }
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  console.log("真实视频评分链路测试");
  console.log(`  模板    ${path.basename(TPL_VIDEO)}（${(fs.statSync(TPL_VIDEO).size / 1024 / 1024).toFixed(1)} MB）`);
  console.log(`  学生    ${path.basename(STU_VIDEO)}（${(fs.statSync(STU_VIDEO).size / 1024 / 1024).toFixed(1)} MB）`);
  console.log(`  资源    ${BASE}`);
  console.log(`  采样    ${FPS} Hz${MAX_DUR > 0 ? `，每段最多 ${MAX_DUR}s` : "，整段"}\n`);

  const server = await startServer();
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ["--disable-web-security", "--autoplay-policy=no-user-gesture-required"],
  });

  try {
    const page = await browser.newPage();
    const consoleLines: string[] = [];
    page.on("console", (m) => consoleLines.push(m.text()));
    page.on("pageerror", (e) => consoleLines.push(`PAGEERROR ${e.message}`));

    const url = `http://localhost:${PORT}/?wasm=${encodeURIComponent(WASM_URL)}&model=${encodeURIComponent(MODEL_URL)}&fps=${FPS}&maxdur=${MAX_DUR}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.__done !== undefined", null, { timeout: 600_000 });
    const r = (await page.evaluate("window.__done")) as RunResult;

    if (!r.ok) {
      console.error(`\n失败：${r.error}`);
      for (const l of consoleLines) console.error("  " + l);
      process.exitCode = 1;
      return;
    }

    const tpl = r.tpl;
    const stu = r.stu;

    console.log("=== 采样 ===");
    console.log(`  模型创建  ${r.modelMs} ms（delegate=${r.delegate}${r.gpuError ? "，GPU 已回退" : ""}）`);
    console.log(
      `  模板视频  ${tpl.w}×${tpl.h} · ${tpl.duration.toFixed(1)}s · 采样 ${tpl.frames.length} 帧 · 检出率 ${(detectRate(tpl) * 100).toFixed(0)}%`
    );
    console.log(
      `  学生视频  ${stu.w}×${stu.h} · ${stu.duration.toFixed(1)}s · 采样 ${stu.frames.length} 帧 · 检出率 ${(detectRate(stu) * 100).toFixed(0)}%`
    );

    // 重采样到评分频率：两段视频采样频率相同，这里主要做「丢帧补空」的一致性处理
    const tplNorm = resampleNormFrames(toNormFrames(tpl), FPS);
    const stuNorm = resampleNormFrames(toNormFrames(stu), FPS);

    const tplFeat = tplNorm.map((f) => extractFeatures(f.pts, f.t));
    const stuFeat = stuNorm.map((f) => extractFeatures(f.pts, f.t));

    const tplDurationMs = tplNorm.length > 0 ? tplNorm[tplNorm.length - 1].t : 0;
    const stuDurationMs = stuNorm.length > 0 ? stuNorm[stuNorm.length - 1].t : 0;

    const segments = buildSegments([], tplDurationMs, 4);

    const result = scoreSession({
      template: tplFeat,
      student: stuFeat,
      templateDurationMs: tplDurationMs,
      studentDurationMs: stuDurationMs,
      segments,
    });

    console.log("\n=== 评分 ===");
    console.log(`  模板时长  ${(tplDurationMs / 1000).toFixed(1)} s · ${tplFeat.length} 帧`);
    console.log(`  学生时长  ${(stuDurationMs / 1000).toFixed(1)} s · ${stuFeat.length} 帧`);
    console.log(`  时长比    ${(stuDurationMs / (tplDurationMs || 1)).toFixed(2)}`);
    console.log(`  有效帧    ${(result.validFrameRatio * 100).toFixed(0)}%`);

    if (!result.scored) {
      console.log(`\n  未评分：${result.reason}`);
      process.exitCode = 1;
      return;
    }

    console.log(`  覆盖率    ${(result.coverage * 100).toFixed(0)}%`);
    console.log(`  置信度    ${result.confidence}`);

    console.log("\n=== 五维得分 ===");
    const order = ["posture", "amplitude", "symmetry", "completeness", "rhythm"] as const;
    const labels: Record<string, string> = {
      posture: "姿态准确度",
      amplitude: "动作幅度",
      symmetry: "左右协调性",
      completeness: "动作完整度",
      rhythm: "节奏一致性",
    };
    for (const k of order) {
      const w = SCORING_CONFIG.weights[k];
      const v = result.dimensions[k];
      console.log(
        `  ${labels[k].padEnd(6, "　")} ${v.toFixed(1).padStart(5)}   ×${w.toFixed(2)} = ${(v * w).toFixed(1)}`
      );
    }
    console.log(`\n  总分      ${result.totalScore.toFixed(1)}（${experimentalBand(result.totalScore)}）`);

    console.log("\n=== 关节平均偏差（学生 − 模板）===");
    for (const d of [...result.jointDeviations].sort((a, b) => b.meanAbs - a.meanAbs)) {
      const label = JOINT_MAP[d.joint]?.label ?? d.joint;
      console.log(
        `  ${label.padEnd(4, "　")} 绝对 ${d.meanAbs.toFixed(1).padStart(5)}°  有符号 ${d.meanSigned
          .toFixed(1)
          .padStart(6)}°  ${d.samples} 帧`
      );
    }

    console.log("\n=== 分段得分 ===");
    for (const s of result.segments) {
      const worst = s.worstJoint ? `，最差 ${JOINT_MAP[s.worstJoint]?.label ?? s.worstJoint} ${s.worstJointDeviation}°` : "";
      console.log(
        `  ${s.name}  ${(s.startMs / 1000).toFixed(1)}–${(s.endMs / 1000).toFixed(1)}s  ${s.score.toFixed(1)} 分${worst}`
      );
    }

    console.log("\n=== 反馈 ===");
    for (const f of result.feedback) {
      console.log(`  [${f.level}] ${f.text}（${f.metric}${f.metricUnit}）`);
    }

    const errs = [...tpl.frames, ...stu.frames].filter((f) => f.err);
    if (errs.length) console.log(`\n推理异常 ${errs.length} 帧：${errs[0].err}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(`\n失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
