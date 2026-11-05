/**
 * 姿态识别与评分核心的单元测试。
 *
 * 覆盖三类风险：
 *  1. 几何正确性——角度、宽高比校正、平移/缩放不变性。
 *  2. 算法行为——DTW 自比、慢放、丢帧、覆盖率。
 *  3. 业务不变量——权重和为 1、模板自评≈100、有效帧不足时拒绝评分。
 *
 * 运行：npm run test:pose
 *
 * 说明：这里用的是**合成关键点**，不是真实摄像头数据。
 * 它能证明公式和管线是对的，但证明不了真实场景的准确率——
 * 后者必须用真人拍摄验证，见交付文档的「未验证项」。
 */

import { angleDeg, computeJointAngles, JOINT_DEFS } from "../src/lib/pose/angles";
import { POSE_VISIBILITY_THRESHOLD } from "../src/lib/pose/config";
import { dtw } from "../src/lib/pose/dtw";
import { extractFeatures } from "../src/lib/pose/features";
import { LM } from "../src/lib/pose/landmarks";
import { LandmarkSmoother, normalizeLandmarks } from "../src/lib/pose/normalize";
import { buildFeatureSequence } from "../src/lib/pose/pipeline";
import type { NormFrame } from "../src/lib/pose/resample";
import { resampleNormFrames } from "../src/lib/pose/resample";
import { scoreSession, weightsSumTo1 } from "../src/lib/pose/score";
import { SCORING_CONFIG } from "../src/lib/pose/scoring-config";
import {
  buildSegments,
  decodeTemplate,
  encodeTemplate,
  templateToNormFrames,
} from "../src/lib/pose/template";
import type { Landmark, PoseFrame, TemplateMeta } from "../src/lib/pose/types";

/* ─────────────────────────── 测试框架 ─────────────────────────── */

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    const msg = err instanceof Error ? err.message : String(err);
    failures.push(`${name}\n      ${msg}`);
    console.log(`  ✗ ${name}\n      ${msg}`);
  }
}

function assert(cond: boolean, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function near(actual: number, expected: number, tol: number, label: string): void {
  if (Math.abs(actual - expected) > tol) {
    throw new Error(`${label}: 期望 ${expected}±${tol}，实际 ${actual.toFixed(3)}`);
  }
}

function section(title: string): void {
  console.log(`\n${title}`);
}

/* ─────────────────────── 合成人体关键点 ─────────────────────── */

interface PoseSpec {
  /** 肩关节角（hip→shoulder 与 shoulder→elbow 的夹角） */
  shoulderL: number;
  shoulderR: number;
  /** 肘关节角（shoulder→elbow 与 elbow→wrist 的夹角） */
  elbowL: number;
  elbowR: number;
  /** 髋关节角（shoulder→hip 与 hip→knee 的夹角） */
  hipL: number;
  hipR: number;
  /** 膝关节角（hip→knee 与 knee→ankle 的夹角） */
  kneeL: number;
  kneeR: number;
  /** 髋中点位置（物理坐标，单位=画面高度） */
  cx: number;
  cy: number;
  /** 整体缩放，模拟远近 */
  scale: number;
  /** 画面宽高比，用于换算成归一化坐标 */
  aspect: number;
}

const DEFAULT_SPEC: PoseSpec = {
  shoulderL: 20,
  shoulderR: 20,
  elbowL: 170,
  elbowR: 170,
  hipL: 178,
  hipR: 178,
  kneeL: 175,
  kneeR: 175,
  cx: 0.5,
  cy: 0.62,
  scale: 1,
  aspect: 16 / 9,
};

const DEG = Math.PI / 180;

function rotate(v: [number, number], deg: number): [number, number] {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
}

function unit(v: [number, number]): [number, number] {
  const m = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / m, v[1] / m];
}

function neg(v: [number, number]): [number, number] {
  return [-v[0], -v[1]];
}

/**
 * 按给定的关节角生成一副骨架。
 *
 * 关键点顺序严格按 MediaPipe 的 33 点定义，未使用的点放在原点、
 * 可见性设为 0——与真实推理「检测不到」的表现一致。
 */
function makePose(spec: PoseSpec): Landmark[] {
  const s = spec.scale;
  const torso = 0.2 * s;
  const shHalf = 0.09 * s;
  const hipHalf = 0.07 * s;

  const hipC: [number, number] = [spec.cx, spec.cy];
  const shC: [number, number] = [spec.cx, spec.cy - torso];

  const lSh: [number, number] = [shC[0] - shHalf, shC[1]];
  const rSh: [number, number] = [shC[0] + shHalf, shC[1]];
  const lHip: [number, number] = [hipC[0] - hipHalf, hipC[1]];
  const rHip: [number, number] = [hipC[0] + hipHalf, hipC[1]];

  const armUpper = 0.16 * s;
  const armFore = 0.15 * s;
  const legUpper = 0.22 * s;
  const legLower = 0.22 * s;

  const up: [number, number] = [0, -1];
  const down: [number, number] = [0, 1];

  /** 上肢：肩角决定上臂方向，肘角决定前臂方向 */
  const arm = (
    shoulder: [number, number],
    hip: [number, number],
    shoulderAngle: number,
    elbowAngle: number,
    side: -1 | 1
  ) => {
    const u = unit([shoulder[0] - hip[0], shoulder[1] - hip[1]]);
    // 注意参考方向：关节角是在**肩关节**处量 (髋−肩) 与 (肘−肩) 的夹角。
    // u 是「肩→髋」的反方向（即向上），所以要让测出来的角度等于 shoulderAngle，
    // 上臂相对 u 的偏转必须是 180 − shoulderAngle。
    const d1 = rotate(u, side * (180 - shoulderAngle));
    const elbow: [number, number] = [
      shoulder[0] + d1[0] * armUpper,
      shoulder[1] + d1[1] * armUpper,
    ];
    // 肘内角 = 向量(肘→肩) 与 (肘→腕) 的夹角
    const d2 = rotate(neg(d1), side * elbowAngle);
    const wrist: [number, number] = [
      elbow[0] + d2[0] * armFore,
      elbow[1] + d2[1] * armFore,
    ];
    return { elbow, wrist };
  };

  /** 下肢：髋角决定大腿方向，膝角决定小腿方向 */
  const leg = (
    hip: [number, number],
    shoulder: [number, number],
    hipAngle: number,
    kneeAngle: number,
    side: -1 | 1
  ) => {
    const u = unit([shoulder[0] - hip[0], shoulder[1] - hip[1]]);
    const d1 = rotate(u, side * hipAngle);
    const knee: [number, number] = [hip[0] + d1[0] * legUpper, hip[1] + d1[1] * legUpper];
    const d2 = rotate(neg(d1), side * kneeAngle);
    const ankle: [number, number] = [
      knee[0] + d2[0] * legLower,
      knee[1] + d2[1] * legLower,
    ];
    return { knee, ankle };
  };

  const la = arm(lSh, lHip, spec.shoulderL, spec.elbowL, -1);
  const ra = arm(rSh, rHip, spec.shoulderR, spec.elbowR, 1);
  const ll = leg(lHip, lSh, spec.hipL, spec.kneeL, -1);
  const rl = leg(rHip, rSh, spec.hipR, spec.kneeR, 1);

  // 物理坐标（单位=画面高度）→ 归一化坐标
  const toNorm = (p: [number, number]): Landmark => ({
    x: p[0] / spec.aspect,
    y: p[1],
    z: 0,
    visibility: 0.99,
  });

  const lms: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0,
  }));

  lms[LM.LEFT_SHOULDER] = toNorm(lSh);
  lms[LM.RIGHT_SHOULDER] = toNorm(rSh);
  lms[LM.LEFT_ELBOW] = toNorm(la.elbow);
  lms[LM.RIGHT_ELBOW] = toNorm(ra.elbow);
  lms[LM.LEFT_WRIST] = toNorm(la.wrist);
  lms[LM.RIGHT_WRIST] = toNorm(ra.wrist);
  lms[LM.LEFT_HIP] = toNorm(lHip);
  lms[LM.RIGHT_HIP] = toNorm(rHip);
  lms[LM.LEFT_KNEE] = toNorm(ll.knee);
  lms[LM.RIGHT_KNEE] = toNorm(rl.knee);
  lms[LM.LEFT_ANKLE] = toNorm(ll.ankle);
  lms[LM.RIGHT_ANKLE] = toNorm(rl.ankle);

  // 头颈：放在肩中点上方，只为让骨架看起来完整
  const head: [number, number] = [shC[0], shC[1] - 0.14 * s];
  lms[LM.NOSE] = toNorm(head);
  lms[LM.LEFT_EAR] = toNorm([head[0] - 0.03 * s, head[1]]);
  lms[LM.RIGHT_EAR] = toNorm([head[0] + 0.03 * s, head[1]]);

  return lms;
}

/** 生成一段随时间摆动的动作序列 */
function makeSequence(opts: {
  frames: number;
  fps: number;
  aspect?: number;
  cx?: number;
  scale?: number;
  /** 每个关节的摆动幅度与相位 */
  swing?: Partial<Record<keyof PoseSpec, number>>;
}): NormFrame[] {
  const fps = opts.fps;
  const aspect = opts.aspect ?? DEFAULT_SPEC.aspect;
  const out: NormFrame[] = [];

  for (let i = 0; i < opts.frames; i += 1) {
    const phase = (i / Math.max(1, opts.frames - 1)) * Math.PI * 2;
    const swing = opts.swing ?? {
      shoulderL: 55,
      shoulderR: 55,
      elbowL: 45,
      elbowR: 45,
      kneeL: 40,
      kneeR: 40,
    };

    const spec: PoseSpec = {
      ...DEFAULT_SPEC,
      aspect,
      cx: opts.cx ?? DEFAULT_SPEC.cx,
      scale: opts.scale ?? 1,
      shoulderL: DEFAULT_SPEC.shoulderL + (swing.shoulderL ?? 0) * (0.5 + 0.5 * Math.sin(phase)),
      shoulderR: DEFAULT_SPEC.shoulderR + (swing.shoulderR ?? 0) * (0.5 + 0.5 * Math.sin(phase + Math.PI)),
      elbowL: DEFAULT_SPEC.elbowL - (swing.elbowL ?? 0) * (0.5 + 0.5 * Math.sin(phase)),
      elbowR: DEFAULT_SPEC.elbowR - (swing.elbowR ?? 0) * (0.5 + 0.5 * Math.sin(phase + Math.PI)),
      kneeL: DEFAULT_SPEC.kneeL - (swing.kneeL ?? 0) * (0.5 + 0.5 * Math.sin(phase)),
      kneeR: DEFAULT_SPEC.kneeR - (swing.kneeR ?? 0) * (0.5 + 0.5 * Math.sin(phase + Math.PI)),
    };

    out.push({
      t: (i * 1000) / fps,
      pts: normalizeLandmarks(makePose(spec), aspect),
    });
  }
  return out;
}

const META: TemplateMeta = {
  videoW: 1280,
  videoH: 720,
  aspect: 1280 / 720,
  model: "lite",
  delegate: "GPU",
  clampCount: 0,
  device: "test",
  appVersion: "test",
};

/* ─────────────────────────── 测试 ─────────────────────────── */

section("1. 角度计算");

check("直角 = 90°", () => {
  near(angleDeg({ x: 0, y: 1, v: 1 }, { x: 0, y: 0, v: 1 }, { x: 1, y: 0, v: 1 }), 90, 1e-6, "直角");
});

check("三点共线且反向 = 180°", () => {
  near(angleDeg({ x: -1, y: 0, v: 1 }, { x: 0, y: 0, v: 1 }, { x: 1, y: 0, v: 1 }), 180, 1e-6, "平角");
});

check("三点重合不返回 NaN", () => {
  const a = angleDeg({ x: 0, y: 0, v: 1 }, { x: 0, y: 0, v: 1 }, { x: 1, y: 1, v: 1 });
  assert(Number.isFinite(a), `应返回有限值，实际 ${a}`);
});

section("2. 宽高比校正");

check("16:9 画面下能还原真实几何角", () => {
  // 物理空间中构造一个精确 90° 的肩角
  const spec: PoseSpec = { ...DEFAULT_SPEC, shoulderL: 90, elbowL: 180 };
  const lms = makePose(spec);
  const norm = normalizeLandmarks(lms, spec.aspect);
  assert(!!norm, "归一化不应返回 null");
  const angles = computeJointAngles(norm);
  near(angles.left_shoulder ?? NaN, 90, 0.5, "左肩角");
});

check("不做宽高比校正时角度会明显偏离（证明校正必要）", () => {
  // 选一组「两条边都斜向」的姿势：此时横向压缩对夹角影响最大。
  // 若四肢都横平竖直，压缩反而几乎不改变角度，测不出问题。
  const spec: PoseSpec = {
    ...DEFAULT_SPEC,
    shoulderL: 45,
    shoulderR: 45,
    elbowL: 90,
    elbowR: 90,
    hipL: 135,
    hipR: 135,
    kneeL: 90,
    kneeR: 90,
  };
  const lms = makePose(spec);
  const right = computeJointAngles(normalizeLandmarks(lms, spec.aspect));
  // 故意用 aspect=1，等价于「把归一化坐标当各向同性」
  const wrong = computeJointAngles(normalizeLandmarks(lms, 1));

  let maxDiff = 0;
  for (const def of JOINT_DEFS) {
    const a = right[def.joint];
    const b = wrong[def.joint];
    if (a === undefined || b === undefined) continue;
    maxDiff = Math.max(maxDiff, Math.abs(a - b));
  }
  assert(maxDiff > 8, `未校正时最大误差应大于 8°，实际 ${maxDiff.toFixed(1)}°`);
});

section("3. 平移与缩放不变性");

check("整体平移后各关节角不变", () => {
  const a = makePose(DEFAULT_SPEC);
  const b = makePose({ ...DEFAULT_SPEC, cx: 0.25, cy: 0.45 });
  const angA = computeJointAngles(normalizeLandmarks(a, DEFAULT_SPEC.aspect));
  const angB = computeJointAngles(normalizeLandmarks(b, DEFAULT_SPEC.aspect));
  for (const def of JOINT_DEFS) {
    near(angB[def.joint] ?? NaN, angA[def.joint] ?? NaN, 0.5, `${def.label}平移后`);
  }
});

check("整体缩放后各关节角不变", () => {
  const a = makePose(DEFAULT_SPEC);
  const b = makePose({ ...DEFAULT_SPEC, scale: 0.55 });
  const angA = computeJointAngles(normalizeLandmarks(a, DEFAULT_SPEC.aspect));
  const angB = computeJointAngles(normalizeLandmarks(b, DEFAULT_SPEC.aspect));
  for (const def of JOINT_DEFS) {
    near(angB[def.joint] ?? NaN, angA[def.joint] ?? NaN, 0.5, `${def.label}缩放后`);
  }
});

check("低可见性关键点被过滤", () => {
  const lms = makePose(DEFAULT_SPEC);
  lms[LM.LEFT_KNEE].visibility = POSE_VISIBILITY_THRESHOLD - 0.1;
  const angles = computeJointAngles(normalizeLandmarks(lms, DEFAULT_SPEC.aspect));
  assert(angles.left_knee === undefined, "左膝应被过滤掉");
  assert(angles.right_knee !== undefined, "右膝应保留");
});

section("4. 平滑");

check("EMA 会削弱单帧抖动", () => {
  const base = makePose(DEFAULT_SPEC);
  const jittered = makePose({ ...DEFAULT_SPEC, shoulderL: DEFAULT_SPEC.shoulderL + 40 });
  const smoother = new LandmarkSmoother(80);

  const p1 = smoother.push(normalizeLandmarks(base, DEFAULT_SPEC.aspect), 0);
  const p2 = smoother.push(normalizeLandmarks(jittered, DEFAULT_SPEC.aspect), 40);
  assert(!!p1 && !!p2, "平滑结果不应为 null");

  const a0 = computeJointAngles(p1).left_shoulder ?? 0;
  const a2 = computeJointAngles(p2).left_shoulder ?? 0;
  const raw = computeJointAngles(normalizeLandmarks(jittered, DEFAULT_SPEC.aspect)).left_shoulder ?? 0;

  // 方向不限：只要平滑结果朝抖动方向移动，且幅度小于原始跳变
  assert(Math.sign(a2 - a0) === Math.sign(raw - a0), "应朝抖动方向移动");
  assert(Math.abs(a2 - a0) < Math.abs(raw - a0), "平滑后变化量应小于原始跳变");
});

check("丢失帧后重置平滑状态，不会拖拽后续帧", () => {
  const smoother = new LandmarkSmoother(200);
  smoother.push(normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect), 0);
  const nulled = smoother.push(null, 100);
  assert(nulled === null, "丢失帧应返回 null");
  const resumed = smoother.push(normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect), 200);
  assert(!!resumed, "恢复后应能继续输出");
});

section("5. 时间重采样");

check("不等间隔输入被重采样为等间隔", () => {
  const frames: NormFrame[] = [
    { t: 0, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
    { t: 130, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
    { t: 290, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
    { t: 500, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
  ];
  const out = resampleNormFrames(frames, 6);
  assert(out.length >= 3, `应至少 3 帧，实际 ${out.length}`);
  const step = 1000 / 6;
  for (let i = 1; i < out.length; i += 1) {
    near(out[i].t - out[i - 1].t, step, 1e-6, `第 ${i} 帧间隔`);
  }
});

check("超过最大间隔不跨过去插值", () => {
  const frames: NormFrame[] = [
    { t: 0, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
    { t: 3000, pts: normalizeLandmarks(makePose(DEFAULT_SPEC), DEFAULT_SPEC.aspect) },
  ];
  const out = resampleNormFrames(frames, 6);
  const middle = out.slice(1, -1);
  assert(middle.length > 0, "应产生中间帧");
  assert(middle.every((f) => f.pts === null), "中间帧应为空，不能跨 3 秒插值");
});

section("6. DTW");

check("同一序列自比对：距离 0、覆盖 1、漂移 0", () => {
  const seq = buildFeatureSequence(makeSequence({ frames: 120, fps: 10 }));
  const r = dtw(seq, seq);
  assert(!!r, "DTW 不应返回 null");
  near(r.distance, 0, 1e-6, "距离");
  near(r.coverage, 1, 1e-6, "覆盖率");
  near(r.meanDrift, 0, 1e-6, "漂移");
});

check("学生慢 50% 仍能对齐（姿态差异小、节奏差异被识别）", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 180, fps: 10 }));
  // 同一动作，但采样密度提高 = 用时更长
  const slow = buildFeatureSequence(makeSequence({ frames: 270, fps: 10 }));
  const r = dtw(template, slow);
  assert(!!r, "DTW 不应返回 null");
  assert(r.distance < 0.06, `姿态代价应很小，实际 ${r.distance.toFixed(4)}`);
  assert(r.coverage > 0.9, `覆盖率应接近 1，实际 ${r.coverage.toFixed(3)}`);
  assert(r.meanDrift < 0.08, `时间漂移应较小，实际 ${r.meanDrift.toFixed(4)}`);
});

check("姿态明显错误时距离显著变大", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 120, fps: 10 }));
  const wrong = buildFeatureSequence(
    makeSequence({
      frames: 120,
      fps: 10,
      swing: { shoulderL: 5, shoulderR: 5, elbowL: 5, elbowR: 5, kneeL: 5, kneeR: 5 },
    })
  );
  const r = dtw(template, wrong);
  assert(!!r, "DTW 不应返回 null");
  assert(r.distance > 0.03, `动作幅度差异应产生明显代价，实际 ${r.distance.toFixed(4)}`);
});

section("7. 模板编解码");

check("编码→解码往返误差在量化精度内", () => {
  const frames: PoseFrame[] = [];
  for (let i = 0; i < 20; i += 1) {
    frames.push({ t: i * 100, landmarks: makePose(DEFAULT_SPEC) });
  }
  const enc = encodeTemplate(frames);
  assert(enc.frameCount === 20, "帧数应保持");
  assert(enc.clampCount === 0, `不应有 clamp，实际 ${enc.clampCount}`);
  assert(enc.data.byteLength === 20 * 166, `字节数应为 20×166，实际 ${enc.data.byteLength}`);

  const dec = decodeTemplate(enc.data, META, buildSegments([], enc.durationMs), 10, 20);
  const a = frames[0].landmarks!;
  const b = dec.frames[0]!;
  for (let i = 0; i < 33; i += 1) {
    near(b[i].x, a[i].x, 1e-4, `第 ${i} 点 x`);
    near(b[i].y, a[i].y, 1e-4, `第 ${i} 点 y`);
    near(b[i].visibility, a[i].visibility, 1 / 255 + 1e-6, `第 ${i} 点 visibility`);
  }
});

check("空帧（没识别到人）能正确往返", () => {
  const frames: PoseFrame[] = [
    { t: 0, landmarks: makePose(DEFAULT_SPEC) },
    { t: 100, landmarks: null },
  ];
  const enc = encodeTemplate(frames);
  const dec = decodeTemplate(enc.data, META, [], 10, 2);
  assert(dec.frames[1] === null, "第 2 帧应为空");
});

check("模板解码后能还原出与原始一致的归一化序列", () => {
  // 注意：编码器接受的是**原始归一化坐标**（MediaPipe 直接输出），
  // 不是 normalizeLandmarks 之后的坐标。喂错会双重归一化。
  const rawFrames: PoseFrame[] = Array.from({ length: 60 }, (_, i) => ({
    t: i * 100,
    landmarks: makePose({ ...DEFAULT_SPEC, shoulderL: DEFAULT_SPEC.shoulderL + i * 0.5 }),
  }));

  const enc = encodeTemplate(rawFrames);
  const dec = decodeTemplate(enc.data, META, [], 10, rawFrames.length);
  const back = templateToNormFrames(dec);

  assert(back.length === rawFrames.length, "帧数应一致");
  for (let i = 0; i < rawFrames.length; i += 1) {
    const expected = normalizeLandmarks(rawFrames[i].landmarks!, META.aspect)!;
    const actual = back[i].pts!;
    assert(!!actual, `第 ${i} 帧不应为空`);
    near(actual[LM.LEFT_KNEE].x, expected[LM.LEFT_KNEE].x, 2e-3, `第 ${i} 帧左膝 x`);
    near(actual[LM.LEFT_KNEE].y, expected[LM.LEFT_KNEE].y, 2e-3, `第 ${i} 帧左膝 y`);
  }
});

section("8. 段落划分");

check("无分界点时按默认段数均分且标记 auto", () => {
  const segs = buildSegments([], 120000, 4);
  assert(segs.length === 4, "应有 4 段");
  assert(segs.every((s) => s.auto), "应全部标记为自动均分");
  near(segs[0].startMs, 0, 1e-6, "首段起点");
  near(segs[3].endMs, 120000, 1e-6, "末段终点");
});

check("2 个分界点切出 3 段，首段从 0 起、末段到总时长", () => {
  const segs = buildSegments([{ t: 30000 }, { t: 70000 }], 100000);
  assert(segs.length === 3, `应切成 3 段，实际 ${segs.length}`);
  near(segs[0].startMs, 0, 1e-6, "首段起点");
  near(segs[0].endMs, 30000, 1e-6, "首段终点");
  near(segs[1].startMs, 30000, 1e-6, "第二段起点");
  near(segs[2].endMs, 100000, 1e-6, "末段终点");
  assert(!segs[0].auto, "手动分界不应是 auto");
});

check("分界点带名字时命名对应段落", () => {
  const segs = buildSegments([{ t: 30000, name: "第二段" }, { t: 70000, name: "第三段" }], 100000);
  assert(segs[0].name === "第 1 段", `首段应自动命名，实际「${segs[0].name}」`);
  assert(segs[1].name === "第二段", `第二段应使用给定名字，实际「${segs[1].name}」`);
  assert(segs[2].name === "第三段", `第三段应使用给定名字，实际「${segs[2].name}」`);
});

check("越界分界点被忽略，不会产生零长段落", () => {
  const segs = buildSegments([{ t: -5 }, { t: 0 }, { t: 100000 }, { t: 120000 }], 100000);
  assert(segs.length >= 1, "至少应有一段");
  for (const s of segs) {
    assert(s.endMs > s.startMs, `段落 ${s.name} 长度非正：${s.startMs}–${s.endMs}`);
  }
});

section("9. 评分");

check("权重合计为 1", () => {
  assert(weightsSumTo1(), `权重和应为 1，实际 ${JSON.stringify(SCORING_CONFIG.weights)}`);
});

check("模板自评 ≈ 100 分", () => {
  const seq = buildFeatureSequence(makeSequence({ frames: 180, fps: 10 }));
  const r = scoreSession({
    template: seq,
    student: seq,
    templateDurationMs: 18000,
    studentDurationMs: 18000,
    segments: buildSegments([], 18000, 4),
  });
  assert(r.scored, `应能评分，实际 ${JSON.stringify(r)}`);
  if (!r.scored) return;
  near(r.totalScore, 100, 1.5, "总分");
  near(r.dimensions.posture, 100, 0.5, "姿态准确度");
  near(r.dimensions.completeness, 100, 0.5, "完整度");
});

check("同一动作换位置/远近后仍 ≈ 100 分（尺度不变）", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 150, fps: 10 }));
  const student = buildFeatureSequence(
    makeSequence({ frames: 150, fps: 10, cx: 0.33, scale: 0.62 })
  );
  const r = scoreSession({
    template,
    student,
    templateDurationMs: 15000,
    studentDurationMs: 15000,
    segments: [],
  });
  assert(r.scored, "应能评分");
  if (!r.scored) return;
  assert(r.totalScore > 96, `站位变化不应显著扣分，实际 ${r.totalScore}`);
});

check("动作幅度明显偏小时幅度分下降并触发反馈", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 150, fps: 10 }));
  const student = buildFeatureSequence(
    makeSequence({
      frames: 150,
      fps: 10,
      swing: { shoulderL: 8, shoulderR: 8, elbowL: 6, elbowR: 6, kneeL: 5, kneeR: 5 },
    })
  );
  const r = scoreSession({
    template,
    student,
    templateDurationMs: 15000,
    studentDurationMs: 15000,
    segments: [],
  });
  assert(r.scored, "应能评分");
  if (!r.scored) return;
  assert(
    r.dimensions.amplitude < 70,
    `幅度分应明显低于 100，实际 ${r.dimensions.amplitude}`
  );
  assert(
    r.feedback.some((f) => f.code.startsWith("amplitude")),
    `应触发幅度反馈，实际 ${JSON.stringify(r.feedback.map((f) => f.code))}`
  );
  assert(r.totalScore < 95, `总分应下降，实际 ${r.totalScore}`);
});

check("慢放时节奏分下降但姿态分仍高", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 150, fps: 10 }));
  const slow = buildFeatureSequence(makeSequence({ frames: 225, fps: 10 }));
  const r = scoreSession({
    template,
    student: slow,
    templateDurationMs: 15000,
    studentDurationMs: 22500,
    segments: [],
  });
  assert(r.scored, "应能评分");
  if (!r.scored) return;
  assert(r.dimensions.posture > 90, `姿态分应仍高，实际 ${r.dimensions.posture}`);
  assert(
    r.feedback.some((f) => f.code === "rhythm.slow"),
    "应触发节奏偏慢反馈"
  );
});

check("有效帧不足时拒绝评分，而不是给一个假分数", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 120, fps: 10 }));
  // 构造大量「没识别到人」的帧
  const bad: NormFrame[] = makeSequence({ frames: 120, fps: 10 }).map((f, i) =>
    i % 10 === 0 ? f : { t: f.t, pts: null }
  );
  const student = buildFeatureSequence(bad);
  const r = scoreSession({
    template,
    student,
    templateDurationMs: 12000,
    studentDurationMs: 12000,
    segments: [],
  });
  assert(!r.scored, "应判定为无法评分");
  if (r.scored) return;
  assert(r.reason.includes("有效识别帧"), `原因应说明有效帧不足，实际「${r.reason}」`);
});

check("所有反馈项都带实测数值，没有空话", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 150, fps: 10 }));
  const student = buildFeatureSequence(
    makeSequence({
      frames: 150,
      fps: 10,
      swing: { shoulderL: 10, shoulderR: 40, elbowL: 8, elbowR: 30, kneeL: 6, kneeR: 25 },
    })
  );
  const r = scoreSession({
    template,
    student,
    templateDurationMs: 15000,
    studentDurationMs: 15000,
    segments: buildSegments([], 15000, 3),
  });
  assert(r.scored, "应能评分");
  if (!r.scored) return;
  assert(r.feedback.length > 0, "应有反馈");
  for (const f of r.feedback) {
    assert(typeof f.metric === "number" && Number.isFinite(f.metric), `${f.code} 缺少实测数值`);
    assert(f.metricUnit.length > 0, `${f.code} 缺少单位`);
    assert(f.text.length > 6, `${f.code} 文案过短`);
  }
});

check("逐段得分覆盖所有段落", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 180, fps: 10 }));
  const student = buildFeatureSequence(makeSequence({ frames: 180, fps: 10, cx: 0.42 }));
  const segs = buildSegments([], 18000, 4);
  const r = scoreSession({
    template,
    student,
    templateDurationMs: 18000,
    studentDurationMs: 18000,
    segments: segs,
  });
  assert(r.scored, "应能评分");
  if (!r.scored) return;
  assert(r.segments.length === 4, `应有 4 段得分，实际 ${r.segments.length}`);
  for (const s of r.segments) {
    assert(s.score >= 0 && s.score <= 100, `分段分应在 0–100，实际 ${s.score}`);
  }
});

section("10. 回归护栏");

check("总分永不超出 0–100（但也不做任何夹取美化）", () => {
  const template = buildFeatureSequence(makeSequence({ frames: 120, fps: 10 }));
  const awful = buildFeatureSequence(
    makeSequence({
      frames: 120,
      fps: 10,
      swing: { shoulderL: 3, shoulderR: 3, elbowL: 3, elbowR: 3, kneeL: 3, kneeR: 3 },
      cx: 0.6,
      scale: 0.4,
    })
  );
  const r = scoreSession({
    template,
    student: awful,
    templateDurationMs: 12000,
    studentDurationMs: 12000,
    segments: [],
  });
  if (!r.scored) return;
  assert(r.totalScore >= 0 && r.totalScore <= 100, `总分越界：${r.totalScore}`);
  assert(
    r.totalScore < 85,
    `明显不合格的动作不应拿到 85 分以上（原系统夹取到 70–85 属伪造），实际 ${r.totalScore}`
  );
});

/* ─────────────────────────── 汇总 ─────────────────────────── */

console.log(`\n${"─".repeat(56)}`);
console.log(`通过 ${passed} 项，失败 ${failed} 项`);
if (failed > 0) {
  console.log("\n失败详情：");
  for (const f of failures) console.log(`  • ${f}`);
  process.exit(1);
}
console.log("全部通过。");
