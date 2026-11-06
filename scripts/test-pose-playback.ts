/**
 * 显示用回放（playback.ts）与实时显示滤波（filter.ts）的单测。
 * 运行：npx tsx scripts/test-pose-playback.ts
 */
import { LANDMARK_COUNT } from "../src/lib/pose/landmarks";
import { createLandmarkBuffer, MAX_GAP_MS, prepareDisplayTrack, sampleTrack } from "../src/lib/pose/playback";
import { DisplayFollower, LandmarkOneEuro, OneEuro } from "../src/lib/pose/filter";
import type { PoseLandmarks, RoutineTemplate } from "../src/lib/pose/types";

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, note = "") => {
  if (cond) pass += 1;
  else fail += 1;
  console.log(`${cond ? "  ✓" : "  ✗"} ${name}${note ? `　${note}` : ""}`);
};

function frame(x: number, y = 0.5, vis = 1): PoseLandmarks {
  return Array.from({ length: LANDMARK_COUNT }, () => ({ x, y, z: 0, visibility: vis }));
}
function tpl(frames: (PoseLandmarks | null)[], fps: number): RoutineTemplate {
  return {
    frameCount: frames.length,
    sampleFps: fps,
    durationMs: Math.round((frames.length * 1000) / fps),
    meta: { videoW: 1280, videoH: 720, aspect: 16 / 9, model: "lite", delegate: "GPU", clampCount: 0, device: "", appVersion: "t" },
    segments: [],
    frames,
  };
}
const out = createLandmarkBuffer();

console.log("── 插值 ──");
{
  // 匀速直线：x 每帧 +0.1（10Hz）。平滑与样条都不应改变匀速直线
  const t = prepareDisplayTrack(tpl(Array.from({ length: 11 }, (_, i) => frame(i * 0.1)), 10));
  sampleTrack(t, 450, out);
  ok("匀速直线中点 = 线性值", Math.abs(out[0].x - 0.45) < 1e-4, out[0].x.toFixed(5));
  sampleTrack(t, 500, out);
  ok("恰好落在帧上取该帧", Math.abs(out[0].x - 0.5) < 1e-4, out[0].x.toFixed(5));
  sampleTrack(t, -200, out);
  ok("t<0 夹到首帧", Math.abs(out[0].x - 0) < 1e-4);
  sampleTrack(t, 99999, out);
  ok("t>时长 夹到末帧", Math.abs(out[0].x - 1) < 1e-4);
  // 60fps 取样：相邻两次的位移应连续（无停顿），每 16.7ms 前进约 0.0167
  let prev = -1;
  let maxStep = 0;
  let minStep = 1;
  for (let ms = 100; ms <= 900; ms += 1000 / 60) {
    sampleTrack(t, ms, out);
    if (prev >= 0) {
      maxStep = Math.max(maxStep, out[0].x - prev);
      minStep = Math.min(minStep, out[0].x - prev);
    }
    prev = out[0].x;
  }
  ok("60Hz 取样每帧都在动（无阶梯）", minStep > 0.012 && maxStep < 0.022, `步长 ${minStep.toFixed(4)}~${maxStep.toFixed(4)}`);
}

console.log("── 空帧与长间隔 ──");
{
  const step = 100;
  const gapFrames = Math.ceil(MAX_GAP_MS / step) + 2; // 超过 MAX_GAP 的空洞
  const frames: (PoseLandmarks | null)[] = [frame(0), frame(0.1), frame(0.2)];
  for (let i = 0; i < gapFrames; i += 1) frames.push(null);
  frames.push(frame(0.9), frame(1.0));
  const t = prepareDisplayTrack(tpl(frames, 10));
  const mid = (3 + gapFrames / 2) * step;
  const has = sampleTrack(t, mid, out);
  ok("长空洞中间不画（不凭空造动作）", !has);
  const near = sampleTrack(t, 3 * step + 50, out);
  ok("空洞边缘短时间内保持最近帧", near && Math.abs(out[0].x - 0.2) < 1e-3, near ? out[0].x.toFixed(3) : "无");

  const short: (PoseLandmarks | null)[] = [frame(0), frame(0.1), null, frame(0.3), frame(0.4)];
  const ts = prepareDisplayTrack(tpl(short, 10));
  const h2 = sampleTrack(ts, 200, out);
  ok("短空洞（≤600ms）按时间线性补", h2 && Math.abs(out[0].x - 0.2) < 0.02, h2 ? out[0].x.toFixed(3) : "无");
  ok("全空模板不画", !sampleTrack(prepareDisplayTrack(tpl([null, null], 10)), 50, out));
}

console.log("── 平滑零相位 ──");
{
  // 30Hz 三角波峰值在第 15 帧，平滑后峰值位置不应偏移
  const frames = Array.from({ length: 31 }, (_, i) => frame(0.5 - Math.abs(i - 15) * 0.02));
  const t = prepareDisplayTrack(tpl(frames, 30));
  let best = -1;
  let bestX = -1;
  for (let i = 0; i <= 30; i += 1) {
    sampleTrack(t, (i * 1000) / 30, out);
    if (out[0].x > bestX) {
      bestX = out[0].x;
      best = i;
    }
  }
  ok("平滑后峰值仍在第 15 帧", best === 15, `峰值帧 ${best}`);
  ok("平滑削峰幅度有限（<0.02）", 0.5 - bestX < 0.02, (0.5 - bestX).toFixed(4));
}

console.log("── One-Euro 与跟随 ──");
{
  const f = new OneEuro();
  let v = 0;
  for (let i = 0; i < 60; i += 1) v = f.filter(1, i * 66);
  ok("阶跃输入 4 秒内收敛", Math.abs(v - 1) < 1e-3, v.toFixed(5));

  const e = new LandmarkOneEuro();
  const buf = createLandmarkBuffer();
  let jitter = 0;
  let last = 0;
  for (let i = 0; i < 40; i += 1) {
    e.push(frame(0.5 + (i % 2 ? 0.004 : -0.004)), i * 66, buf);
    if (i > 20) jitter = Math.max(jitter, Math.abs(buf[0].x - last));
    last = buf[0].x;
  }
  ok("静止抖动 ±0.004 被压到 < 0.003", jitter < 0.003, jitter.toFixed(5));
  ok("null 输入返回 false 并重置", e.push(null, 3000, buf) === false);

  const fol = new DisplayFollower(45);
  fol.setTarget(frame(0));
  fol.step(0);
  fol.setTarget(frame(1));
  const a = fol.step(16.7)![0].x;
  const b = fol.step(33.3)![0].x;
  const c = fol.step(200)![0].x;
  ok("跟随器逐帧逼近目标", a > 0 && b > a && c > 0.95, `${a.toFixed(3)} → ${b.toFixed(3)} → ${c.toFixed(3)}`);
  fol.setTarget(null);
  ok("目标为 null 时不画", fol.step(220) === null);
}

console.log(`\n${fail === 0 ? "全部通过" : "存在失败"}：${pass} 通过，${fail} 失败`);
process.exitCode = fail === 0 ? 0 : 1;
