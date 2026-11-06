/**
 * 录制重采样（uniform.ts）的单测。
 * 运行：npx tsx scripts/test-pose-uniform.ts
 */
import { resampleToUniform } from "../src/lib/pose/uniform";
import type { PoseFrame, PoseLandmarks } from "../src/lib/pose/types";
import { LANDMARK_COUNT } from "../src/lib/pose/landmarks";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, note = "") => {
  if (cond) pass += 1; else fail += 1;
  console.log(`${cond ? "  ✓" : "  ✗"} ${name}${note ? `　${note}` : ""}`);
};
function frame(t: number, x: number): PoseFrame {
  const lms: PoseLandmarks = Array.from({ length: LANDMARK_COUNT }, () => ({ x, y: 0.5, z: 0, visibility: 1 }));
  return { t, landmarks: lms };
}

console.log("── 等间隔网格 ──");
{
  // 抖动采样：0, 30, 70, 90, 200, 210, 215, 400（毫秒），不要精确等距
  const raw = [0, 30, 70, 90, 200, 210, 215, 400].map(( t, i) => frame(t, i / 10));
  const r = resampleToUniform(raw);
  const step = 1000 / r.fps;
  const gaps = r.frames.slice(1).map((f, i) => Math.round((f.t - r.frames[i].t) * 1000) / 1000);
  ok("帧间隔严格等距", gaps.every((g) => Math.abs(g - step) < 1e-3), `step=${step.toFixed(3)}ms`);
  ok("帧序号 × 步长 = 时间戳", r.frames.every((f, i) => Math.abs(f.t - i * step) < 1e-6));
  ok("总时长接近原始跨度", Math.abs(r.durationMs - 400) <= step + 1, `${r.durationMs}ms`);
  ok("网格频率落在 8–30", r.fps >= 8 && r.fps <= 30, `${r.fps}`);
}

console.log("── 插值 ──");
{
  // 抖动采样、但内容随时间线性变化（x = t/130）：重采样后每个网格帧都应落在直线上
  const raw = [0, 45, 85, 130].map((t) => frame(t, t / 130));
  const r = resampleToUniform(raw);
  const maxErr = Math.max(
    ...r.frames.filter((f) => f.landmarks).map((f) => Math.abs(f.landmarks![0].x - f.t / 130))
  );
  ok("抖动采样重采样后仍线性", maxErr < 0.03, `最大偏差 ${maxErr.toFixed(3)}`);
}

console.log("── 空档 ──");
{
  const raw: PoseFrame[] = [frame(0, 0), frame(50, 0.1), { t: 60, landmarks: null }, { t: 500, landmarks: null }, frame(600, 0.9)];
  const r = resampleToUniform(raw);
  // 60–500 之间没有数据：对应网格帧应为空，不要凭空补
  const step = 1000 / r.fps;
  const idx = Math.round(300 / step);
  const f = r.frames[idx];
  ok("长空档不凭空补动作", !f || !f.landmarks, f?.landmarks ? "补出了动作" : "留空");
  ok("空档后仍有帧", r.frames.some((x) => x.landmarks));
}

console.log("── 边界 ──");
{
  ok("空输入返回空", resampleToUniform([]).frames.length === 0);
  const one = resampleToUniform([frame(0, 0)]);
  ok("单帧不崩", one.frames.length >= 2 && one.fps >= 8);
}

console.log(`\n${fail === 0 ? "全部通过" : "存在失败"}：${pass} 通过，${fail} 失败`);
process.exitCode = fail === 0 ? 0 : 1;
