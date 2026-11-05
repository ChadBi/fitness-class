/**
 * 画布与「object-contain」画面像素对齐。
 *
 * 视频用 object-contain 时四周会留黑边。如果直接把归一化坐标乘画布尺寸，
 * 骨架会相对人体整体偏移——这是最容易忽略、又最影响观感的错位。
 * 这里按同样的 contain 规则算出缩放与偏移，绘制前 setTransform 一次即可。
 */

export interface CanvasView {
  /** 缩放系数（已含 devicePixelRatio） */
  a: number;
  /** 平移 x（设备像素） */
  e: number;
  /** 平移 y（设备像素） */
  f: number;
  /** 内容原始宽高（视频像素 / 参考画布像素） */
  vw: number;
  vh: number;
}

/**
 * 让画布的 backing store 跟随显示尺寸，并返回 contain 变换。
 *
 * @returns null 表示尺寸还没准备好（容器未布局或宽高为 0）
 */
export function fitCanvasToContain(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  contentW: number,
  contentH: number
): CanvasView | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2 || contentW <= 0 || contentH <= 0) return null;

  // 限制在 2 倍，避免 3x 屏上把画布撑到几千万像素
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = Math.round(rect.width * dpr);
  const bh = Math.round(rect.height * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }

  const scale = Math.min(rect.width / contentW, rect.height / contentH);
  const offX = (rect.width - contentW * scale) / 2;
  const offY = (rect.height - contentH * scale) / 2;

  return {
    a: scale * dpr,
    e: offX * dpr,
    f: offY * dpr,
    vw: contentW,
    vh: contentH,
  };
}

/** 清空整块画布（忽略当前变换） */
export function clearAll(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}
