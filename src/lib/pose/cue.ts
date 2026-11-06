/**
 * 训练提示音：倒计时、开始、段落切换。
 *
 * 用 Web Audio 振荡器现场合成，不需要音频文件，也不需要麦克风权限。
 * 浏览器要求 AudioContext 在用户手势里创建/恢复，所以必须先在「开始训练」的点击里调 unlockCues()。
 * 声音关闭时一律不创建 AudioContext。
 */

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

/** 在用户手势里调用一次 */
export function unlockCues(): void {
  const c = getCtx();
  if (c && c.state === "suspended") void c.resume();
}

function tone(freq: number, startOffset: number, duration: number, gain = 0.18): void {
  const c = ctx;
  if (!c || c.state !== "running") return;
  const t0 = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export type CueKind = "tick" | "go" | "segment" | "end";

export function playCue(kind: CueKind): void {
  switch (kind) {
    case "tick":
      tone(880, 0, 0.14);
      break;
    case "go":
      tone(1320, 0, 0.42, 0.22);
      break;
    case "segment":
      tone(990, 0, 0.11, 0.14);
      tone(1320, 0.13, 0.16, 0.14);
      break;
    case "end":
      tone(1320, 0, 0.16);
      tone(990, 0.18, 0.16);
      tone(660, 0.36, 0.3);
      break;
  }
}

/** 是否已经创建过（测试用：声音关闭时应为 false） */
export function cuesCreated(): boolean {
  return ctx !== null;
}
