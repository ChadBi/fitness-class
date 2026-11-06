/**
 * 实时骨架的**显示**平滑。
 *
 * 推理只有 15Hz 左右，而摄像头画面是 30Hz。以前骨架只在推理帧上画，
 * 画面跑 30 帧、骨架跳 15 次，看起来就是「一顿一顿」。
 *
 * 这里两步：
 *  1. One-Euro 滤波（Casiez 2012）：静止时强平滑去抖，快速运动时自动放开，减少拖影。
 *  2. DisplayFollower：在推理帧之间，每个视频帧把显示坐标向最新目标做指数逼近，
 *     骨架就能以摄像头帧率连续运动（代价是约一个推理周期的视觉延迟）。
 *
 * 只作用于绘制。LiveFrame.raw / norm 与评分链路不经过这里。
 */

import { LANDMARK_COUNT } from "./landmarks";
import type { PoseLandmarks } from "./types";

class LowPass {
  private y = 0;
  private init = false;
  filter(x: number, alpha: number): number {
    if (!this.init) {
      this.init = true;
      this.y = x;
      return x;
    }
    this.y = alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  last(): number {
    return this.y;
  }
  reset(): void {
    this.init = false;
  }
}

function alphaFor(cutoff: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dtSec);
}

/** 单通道 One-Euro */
export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();
  private lastT = -1;

  constructor(
    private readonly minCutoff = 1.4,
    private readonly beta = 18,
    private readonly dCutoff = 1.0
  ) {}

  filter(value: number, tMs: number): number {
    if (this.lastT < 0) {
      this.lastT = tMs;
      this.dx.filter(0, 1);
      return this.x.filter(value, 1);
    }
    const dt = Math.max(1e-3, (tMs - this.lastT) / 1000);
    this.lastT = tMs;
    const prev = this.x.last();
    const edx = this.dx.filter((value - prev) / dt, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, alphaFor(cutoff, dt));
  }

  reset(): void {
    this.x.reset();
    this.dx.reset();
    this.lastT = -1;
  }
}

/** 33 点 × (x, y) 的 One-Euro */
export class LandmarkOneEuro {
  private fx: OneEuro[];
  private fy: OneEuro[];

  constructor(minCutoff = 1.4, beta = 18) {
    this.fx = Array.from({ length: LANDMARK_COUNT }, () => new OneEuro(minCutoff, beta));
    this.fy = Array.from({ length: LANDMARK_COUNT }, () => new OneEuro(minCutoff, beta));
  }

  /** 原地写入 out；lms 为 null 时重置（人离开画面后重新起滤波，避免从旧位置拖过来） */
  push(lms: PoseLandmarks | null, tMs: number, out: PoseLandmarks): boolean {
    if (!lms) {
      this.reset();
      return false;
    }
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const p = lms[i];
      const o = out[i];
      if (!p) {
        o.visibility = 0;
        continue;
      }
      o.x = this.fx[i].filter(p.x, tMs);
      o.y = this.fy[i].filter(p.y, tMs);
      o.z = p.z;
      o.visibility = p.visibility;
    }
    return true;
  }

  reset(): void {
    for (const f of this.fx) f.reset();
    for (const f of this.fy) f.reset();
  }
}

/**
 * 显示跟随器：每个视频帧调用 step()，让显示坐标以时间常数 tauMs 逼近目标。
 * 目标由推理帧（经 One-Euro）更新；没有目标时返回 false（不画）。
 */
export class DisplayFollower {
  private target: PoseLandmarks;
  private shown: PoseLandmarks;
  private hasTarget = false;
  private hasShown = false;
  private lastT = 0;

  constructor(private readonly tauMs = 45) {
    this.target = blank();
    this.shown = blank();
  }

  setTarget(lms: PoseLandmarks | null): void {
    if (!lms) {
      this.hasTarget = false;
      this.hasShown = false;
      return;
    }
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const s = lms[i];
      const t = this.target[i];
      t.x = s.x;
      t.y = s.y;
      t.z = s.z;
      t.visibility = s.visibility;
    }
    this.hasTarget = true;
  }

  /** 返回当前要画的帧；null = 不画 */
  step(nowMs: number): PoseLandmarks | null {
    if (!this.hasTarget) return null;
    if (!this.hasShown) {
      for (let i = 0; i < LANDMARK_COUNT; i += 1) Object.assign(this.shown[i], this.target[i]);
      this.hasShown = true;
      this.lastT = nowMs;
      return this.shown;
    }
    const dt = Math.max(0, nowMs - this.lastT);
    this.lastT = nowMs;
    const a = this.tauMs <= 0 ? 1 : 1 - Math.exp(-dt / this.tauMs);
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const s = this.shown[i];
      const t = this.target[i];
      s.x += (t.x - s.x) * a;
      s.y += (t.y - s.y) * a;
      s.z = t.z;
      s.visibility = t.visibility;
    }
    return this.shown;
  }

  reset(): void {
    this.hasTarget = false;
    this.hasShown = false;
  }
}

function blank(): PoseLandmarks {
  return Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
}
