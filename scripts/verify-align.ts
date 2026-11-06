/**
 * 量化「骨架 vs 真人画面」的时间偏差。
 *
 * 做法：
 *  1. 从库里取模板帧（frameData）；从 dev 服务取录制的示范视频（blob，同源，不会污染画布）。
 *  2. 页面里对视频若干时刻跑一次离线推理，拿到「这一时刻画面里人的关键点」。
 *  3. 对每个候选时间偏移 L，把模板在 (视频时刻 − 视频偏移 + L) 处的帧与离线推理结果比较，
 *     取所有可见点的平均像素距离；误差最小的 L 就是当前骨架相对画面的真实偏差。
 *
 * 期望：L ≈ 0，且 L=0 时的误差接近候选里最小的那个（也就是没有系统偏差）。
 *
 * 运行：AUTH_SECRET=xxx npx tsx scripts/verify-align.ts --site http://localhost:3000 --routine <id>
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { chromium } from "playwright-core";
import { decodeTemplate } from "../src/lib/pose/template";
import { LANDMARK_COUNT } from "../src/lib/pose/landmarks";
import type { TemplateMeta } from "../src/lib/pose/types";

const arg = (n: string, d = "") => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const SITE = arg("site", "http://localhost:3000").replace(/\/+$/, "");
const ROUTINE = arg("routine");
const SECRET = (process.env.AUTH_SECRET ?? "").trim();

if (!ROUTINE) throw new Error("需要 --routine");
if (SECRET.length < 16) throw new Error("需要 AUTH_SECRET");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function mint(secret: string, uid: string, role: "STUDENT" | "TEACHER", sid?: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: "HS256", typ: "JWT" });
  const p = b64({ uid, role, name: "对齐检测", sid, iat: now, exp: now + 1800 });
  return `${h}.${p}.${crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
}

/**
 * 页面内采样代码。
 *
 * **必须是字符串**：tsx 用 esbuild 转译并开启 keepNames，函数体里会插入 `__name(...)`，
 * 序列化进页面执行时直接 `ReferenceError: __name is not defined`（见 scripts/lib/dom-probe.ts）。
 */
const SAMPLE_JS = String.raw`(async () => {
  const t0 = performance.now();
  const log = (s) => console.log("[sample] " + s + " @" + Math.round(performance.now() - t0) + "ms");
  const { FilesetResolver, PoseLandmarker } = await import("/__vision_bundle.mjs");
  const fileset = await FilesetResolver.forVisionTasks("/pose/v1.1.1/wasm");
  const lm = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "/pose/v1.1.1/models/pose_landmarker_lite.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numPoses: 1,
  });
  log("landmarker ready");
  const blob = await (await fetch("/api/aerobics/routines/" + window.__RID + "/video", { credentials: "include" })).blob();
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true;
  v.src = URL.createObjectURL(blob);
  document.body.appendChild(v);
  await new Promise((res, rej) => {
    v.onloadeddata = () => res(null);
    v.onerror = () => rej(new Error("video error"));
    setTimeout(() => rej(new Error("video load timeout")), 20000);
  });
  const dur = v.duration;
  const times = window.__TIMES.filter((t) => t < dur - 0.1);
  const out = [];
  let ts = 1;
  for (const t of times) {
    if (Math.abs(v.currentTime - t) > 1e-3) {
      await new Promise((res) => { v.onseeked = () => res(null); v.currentTime = t; });
    }
    await new Promise((res) => requestAnimationFrame(() => res(null)));
    const res = lm.detectForVideo(v, ts);
    ts += 40;
    const p = res.landmarks && res.landmarks[0];
    out.push([Math.round(v.currentTime * 1000), p ? p.map((q) => [q.x, q.y, q.visibility]) : null]);
  }
  log("sampled " + out.length);
  return { duration: dur, samples: out };
})()`;

interface Sample {
  t: number;
  pts: number[][];
}

function templateAt(
  frames: ReturnType<typeof decodeTemplate>["frames"],
  fps: number,
  tMs: number
): number[][] | null {
  const pos = Math.max(0, Math.min(frames.length - 1, (tMs / 1000) * fps));
  const i0 = Math.floor(pos);
  const i1 = Math.min(frames.length - 1, i0 + 1);
  const a = frames[i0];
  const b = frames[i1];
  if (!a && !b) return null;
  if (!a) return b!.map((p) => [p.x, p.y, p.visibility]);
  if (!b) return a.map((p) => [p.x, p.y, p.visibility]);
  const r = pos - i0;
  const out: number[][] = [];
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const pa = a[i];
    const pb = b[i];
    out.push([pa.x + (pb.x - pa.x) * r, pa.y + (pb.y - pa.y) * r, Math.min(pa.visibility, pb.visibility)]);
  }
  return out;
}

function meanError(a: number[][], b: number[][]): { err: number; n: number } {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    // 面部点受表情影响大，只用身体点做对齐判定
    if (i <= 10) continue;
    const pa = a[i];
    const pb = b[i];
    if (!pa || !pb) continue;
    if (pa[2] < 0.25 || pb[2] < 0.25) continue;
    sum += Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
    n += 1;
  }
  return { err: n ? sum / n : NaN, n };
}
async function main() {
  const prisma = new PrismaClient();
  const routine = await prisma.aerobicRoutine.findUnique({
    where: { id: ROUTINE },
    select: { id: true, name: true, frameData: true, frameCount: true, sampleFps: true, durationMs: true, videoOffsetMs: true, meta: true, segments: true, videoPath: true },
  });
  const student = await prisma.user.findFirst({ where: { loginName: "2023010001" }, select: { id: true, studentId: true } });
  await prisma.$disconnect();
  if (!routine) throw new Error("套路不存在");
  if (!routine.videoPath) throw new Error("该套路没有示范视频");
  if (!student?.studentId) throw new Error("本地库缺少演示学生");

  const meta = routine.meta as unknown as TemplateMeta;
  const tpl = decodeTemplate(
    new Uint8Array(routine.frameData),
    meta,
    (routine.segments ?? []) as never,
    routine.sampleFps,
    routine.frameCount
  );
  console.log(`套路 ${routine.name}　${routine.sampleFps} 帧/秒　${routine.frameCount} 帧　视频偏移 ${routine.videoOffsetMs}ms`);

  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(fs.existsSync);
  if (!exe) throw new Error("找不到 Chrome");
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
  await ctx.addCookies([
    {
      name: "fc_session",
      value: mint(SECRET, student.id, "STUDENT", student.studentId),
      domain: new URL(SITE).hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 200)));
  page.on("console", (m) => { const t = m.text(); if (t.startsWith("[sample]")) console.log(t); });
  console.log("打开页面…");
  await page.goto(`${SITE}/login`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  console.log("页面就绪，准备注入身份…");
  // 采样时刻：视频偏移之后、模板时长之内均匀取 8 个点
  const startSec = routine.videoOffsetMs / 1000;
  const spanSec = routine.durationMs / 1000;
  const times = Array.from({ length: 8 }, (_, i) => startSec + 0.3 + (spanSec - 1.0) * (i / 7));
  await page.evaluate(
    ([rid, ts]) => {
      (window as unknown as { __RID: string; __TIMES: number[] }).__RID = rid as string;
      (window as unknown as { __RID: string; __TIMES: number[] }).__TIMES = ts as number[];
    },
    [ROUTINE, times] as const
  );
  const res = (await Promise.race([
    page.evaluate(SAMPLE_JS) as Promise<{ duration: number; samples: Array<[number, number[][] | null]> }>,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error("页面内采样超时（150s）")), 150_000)),
  ])) as { duration: number; samples: Array<[number, number[][] | null]> };
  await browser.close();

  const samples: Sample[] = res.samples
    .filter((s): s is [number, number[][]] => !!s[1])
    .map(([t, pts]) => ({ t, pts }));
  console.log(`视频 ${res.duration.toFixed(2)}s　有效采样 ${samples.length}/${res.samples.length}`);
  if (samples.length < 4) throw new Error("样本不足，无法判断");

  // 候选偏移：相对当前存储值，L 为正表示「视频应该再往后」
  const lags = Array.from({ length: 41 }, (_, i) => (i - 20) * 50);
  const results: Array<{ lag: number; err: number }> = [];
  for (const lag of lags) {
    let sum = 0;
    let n = 0;
    for (const s of samples) {
      const tT = s.t - routine.videoOffsetMs + lag;
      if (tT < 0 || tT > tpl.durationMs) continue;
      const tf = templateAt(tpl.frames, tpl.sampleFps, tT);
      if (!tf) continue;
      const { err, n: cnt } = meanError(s.pts, tf);
      if (Number.isFinite(err) && cnt >= 12) {
        sum += err;
        n += 1;
      }
    }
    if (n >= 4) results.push({ lag, err: sum / n });
  }
  results.sort((a, b) => a.err - b.err);
  const best = results[0];
  const atZero = results.find((r) => r.lag === 0);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  console.log("\n=== 最佳偏移（正数 = 视频应再往后）===");
  for (const r of results.slice(0, 5)) console.log(`  ${r.lag > 0 ? "+" : ""}${r.lag}ms  平均偏差 ${pct(r.err)}`);
  console.log(`\n当前偏移（0ms）平均偏差：${atZero ? pct(atZero.err) : "样本不足"}`);
  console.log(`最佳偏移：${best.lag > 0 ? "+" : ""}${best.lag}ms，平均偏差 ${pct(best.err)}`);
  const verdict = Math.abs(best.lag) <= 100 ? "对齐良好（偏差 ≤ 100ms）" : `仍有约 ${best.lag}ms 的系统偏差`;
  console.log(`\n结论：${verdict}`);
  process.exitCode = Math.abs(best.lag) <= 100 ? 0 : 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
