/**
 * 从一段标准示范视频生成健美操模板并写入线上库。
 *
 * 为什么需要它：
 *   正常流程是教师在「录制」页对着摄像头做一遍，浏览器实时采样 10Hz 存成模板。
 *   但教室现场不方便（人多、光线差、要反复试），而我们已经有了标准示范视频，
 *   完全可以离线跑一遍同样的算法产出等价模板——采样率、编码格式、元信息全部一致。
 *
 * 它做的事：
 *   1. 起本地服务器 serve 视频 + MediaPipe SDK
 *   2. 系统 Chrome 里从线上真实 URL 加载 wasm 与模型，按 POSE_RECORD_FPS（当前 30Hz）采样
 *   3. 用项目自己的 encodeTemplate 量化成 bytea（每帧 166 字节）
 *   4. multipart 上传到 /api/aerobics/routines，走的是教师录制完全相同的接口与校验
 *
 * 鉴权：用 AUTH_SECRET 现签一个教师会话 token（与 scripts/mktoken.cjs 同款），
 *   不接触任何人的密码。AUTH_SECRET 从环境变量读，不接受命令行参数，避免进 shell 历史。
 *
 * 运行：
 *   # 只看结果不写库
 *   AUTH_SECRET=xxx npx tsx scripts/seed-aerobic-routine.ts --dry-run
 *   # 真正写入
 *   AUTH_SECRET=xxx npx tsx scripts/seed-aerobic-routine.ts --teacher 13900000001
 */

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";
import { POSE_RECORD_FPS } from "../src/lib/pose/config";
import { encodeTemplate, BYTES_PER_FRAME, buildSegments } from "../src/lib/pose/template";
import type { PoseFrame, PoseLandmarks } from "../src/lib/pose/types";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = 8793;

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const VIDEO = arg("video", "E:/python/AIPE/AIPEdev/video/标准teas.mp4");
const NAME = arg("name", "大众健美操一级（标准示范）");
const DESC = arg("desc", `由标准示范视频离线生成，采样 ${POSE_RECORD_FPS}Hz`);
const LEVEL = arg("level", "LEVEL_1");
const API = arg("api", "https://tice.chaina1.com").replace(/\/+$/, "");
const TEACHER = arg("teacher", "13900000001");
const BASE = arg("base", API);
const VERSION = arg("version", "1.1.1");
const MODEL = arg("model", "lite");
const DRY = flag("dry-run");

const WASM_URL = `${BASE}/pose/v${VERSION}/wasm`;
const MODEL_URL = `${BASE}/pose/v${VERSION}/models/pose_landmarker_${MODEL}.task`;

/* ─────────────────────────── 采样页 ─────────────────────────── */

const HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>record</title></head>
<body>
<script type="module">
import { FilesetResolver, PoseLandmarker } from "/vision_bundle.mjs";

const q = new URLSearchParams(location.search);
const WASM = q.get("wasm"), MODEL = q.get("model");
const FPS = Number(q.get("fps") || 10);
const step = 1 / FPS;

async function run() {
  try {
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    let lm, delegate = "GPU", gpuError = null;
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

    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto";
    v.src = "/video.mp4";
    await new Promise((res, rej) => {
      v.onloadedmetadata = () => res();
      v.onerror = () => rej(new Error("video load failed"));
    });

    const frames = [];
    for (let k = 0; k * step < v.duration - 0.02; k += 1) {
      const t = k * step;
      v.currentTime = t;
      await new Promise((res) => { v.onseeked = () => res(); });

      let lms = null;
      try {
        const r = lm.detectForVideo(v, Math.round(t * 1000) + 1);
        lms = r && r.landmarks && r.landmarks[0];
      } catch { /* 单帧失败按未检出处理 */ }

      frames.push({
        t: Math.round(t * 1000),
        lms: lms ? lms.map((p) => [p.x, p.y, p.z || 0, p.visibility == null ? 1 : p.visibility]) : null,
      });
    }

    window.__done = {
      ok: true, delegate, gpuError,
      w: v.videoWidth, h: v.videoHeight, duration: v.duration, frames,
    };
  } catch (e) {
    window.__done = { ok: false, error: String(e && e.message || e) };
  }
}
run();
</script>
</body></html>`;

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
  res.writeHead(200, { "Content-Length": size, "Accept-Ranges": "bytes", "Content-Type": "video/mp4" });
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
    if (url.pathname === "/video.mp4") return serveFile(VIDEO, req, res);
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

/* ─────────────────────────── 会话 token ─────────────────────────── */

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** 与 src/lib/auth/session.ts 的 HS256 JWT 保持一致的签名方式 */
function mintToken(secret: string, uid: string, name: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid, role: "TEACHER", name, iat: now, exp: now + 1800 });
  const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${sig}`;
}

/* ─────────────────────────── 主流程 ─────────────────────────── */

interface RawFrame {
  t: number;
  lms: number[][] | null;
}

/** 页面回传的结果包 */
interface SampleResult {
  ok: boolean;
  error?: string;
  delegate: "GPU" | "CPU";
  gpuError: string | null;
  w: number;
  h: number;
  duration: number;
  frames: RawFrame[];
}

async function main() {
  if (!fs.existsSync(VIDEO)) throw new Error(`视频不存在：${VIDEO}`);
  const exe = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!exe) throw new Error("找不到 Chrome / Edge");

  console.log("从视频生成健美操模板");
  console.log(`  视频    ${path.basename(VIDEO)}（${(fs.statSync(VIDEO).size / 1024 / 1024).toFixed(1)} MB）`);
  console.log(`  名称    ${NAME}`);
  console.log(`  采样    ${POSE_RECORD_FPS} Hz`);
  console.log(`  目标    ${DRY ? "仅本地验证，不写库" : `${API}（教师 ${TEACHER}）`}\n`);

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

    const url = `http://localhost:${PORT}/?wasm=${encodeURIComponent(WASM_URL)}&model=${encodeURIComponent(MODEL_URL)}&fps=${POSE_RECORD_FPS}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.__done !== undefined", null, { timeout: 900_000 });
    const r = (await page.evaluate("window.__done")) as SampleResult;

    if (!r.ok) {
      console.error(`\n采样失败：${r.error}`);
      for (const l of consoleLines) console.error("  " + l);
      process.exitCode = 1;
      return;
    }

    const raw = r.frames;
    const detected = raw.filter((f) => f.lms).length;

    console.log("=== 采样 ===");
    console.log(`  画面      ${r.w}×${r.h} · ${Number(r.duration).toFixed(1)}s`);
    console.log(`  帧数      ${raw.length}（检出 ${detected}，${((detected / raw.length) * 100).toFixed(0)}%）`);
    console.log(`  推理档位  ${r.delegate}${r.gpuError ? "（GPU 已回退）" : ""}`);

    const frames: PoseFrame[] = raw.map((f) => ({
      t: f.t,
      landmarks: f.lms
        ? (f.lms.map(([x, y, z, v]) => ({ x, y, z, visibility: v })) as PoseLandmarks)
        : null,
    }));

    const enc = encodeTemplate(frames);
    const segments = buildSegments([], enc.durationMs, 4);

    console.log("\n=== 编码 ===");
    console.log(`  时长      ${(enc.durationMs / 1000).toFixed(1)} s`);
    console.log(`  帧数      ${enc.frameCount}`);
    console.log(`  体积      ${(enc.data.byteLength / 1024).toFixed(1)} KB（每帧 ${BYTES_PER_FRAME} 字节）`);
    console.log(`  越界 clamp ${enc.clampCount} 个点${enc.clampCount > 0 ? "（异常，检查数据）" : ""}`);
    console.log(`  分段      ${segments.map((s) => s.name).join(" / ")}`);

    if (DRY) {
      console.log("\n--dry-run：不写库。去掉该参数即可入库。");
      return;
    }

    const secret = (process.env.AUTH_SECRET ?? "").trim();
    if (secret.length < 16) {
      throw new Error("环境变量 AUTH_SECRET 未设置（至少 16 字符），无法签发会话");
    }

    const meta = {
      videoW: r.w,
      videoH: r.h,
      aspect: r.w / r.h,
      model: MODEL as "lite" | "full",
      delegate: r.delegate,
      clampCount: enc.clampCount,
      device: `离线生成：${path.basename(VIDEO)}`,
      appVersion: "seed-script",
    };

    const form = new FormData();
    form.set(
      "meta",
      JSON.stringify({
        name: NAME,
        description: DESC,
        level: LEVEL,
        sampleFps: POSE_RECORD_FPS,
        frameCount: enc.frameCount,
        durationMs: enc.durationMs,
        meta,
        segments,
      })
    );
    // Blob 只接受 ArrayBuffer 支撑的视图，切一份纯 ArrayBuffer 出来最省事
    const buf = enc.data.buffer.slice(
      enc.data.byteOffset,
      enc.data.byteOffset + enc.data.byteLength
    ) as ArrayBuffer;
    form.set("frames", new Blob([buf], { type: "application/octet-stream" }), "frames.bin");

    console.log("\n=== 上传 ===");
    const res = await fetch(`${API}/api/aerobics/routines`, {
      method: "POST",
      headers: { cookie: `fc_session=${mintToken(secret, TEACHER, "模板导入")}` },
      body: form,
    });
    const text = await res.text();

    if (!res.ok) {
      console.error(`  HTTP ${res.status}`);
      console.error(`  ${text.slice(0, 500)}`);
      process.exitCode = 1;
      return;
    }

    const json = JSON.parse(text) as { routine?: { id: string; name: string; durationMs: number } };
    console.log(`  HTTP ${res.status}`);
    console.log(`  模板 ID   ${json.routine?.id}`);
    console.log(`  名称      ${json.routine?.name}（${((json.routine?.durationMs ?? 0) / 1000).toFixed(1)}s）`);
    console.log("\n完成。学生端 /me/aerobics 现在能看到这套标准动作了。");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(`\n失败：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
