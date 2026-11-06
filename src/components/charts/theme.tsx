import React, { useId } from "react";

/**
 * 图表共用的视觉层：配色映射、柔光滤镜、入场动画、打印覆盖。
 *
 * 只有 CSS 与 SVG，没有客户端逻辑；服务端组件和客户端组件都能用。
 */

/**
 * 老页面里写死的十六进制色 → 语义色变量。
 * 调用方（教师端等）仍在传 "#4C8DFF" 这类值；在这里统一换成主题变量，
 * 浅色主题和打印下就会跟着切换，而不需要改调用方。
 */
const LEGACY: Record<string, string> = {
  "#4c8dff": "rgb(var(--c-brand))",
  "#6c7c95": "rgb(var(--c-sub))",
  "#3dd6c4": "rgb(var(--c-track))",
  "#fbbf24": "rgb(var(--c-pass))",
  "#d97706": "rgb(var(--c-pass))",
};

export function chartColor(c: string): string {
  return LEGACY[c.trim().toLowerCase()] ?? c;
}

export const C = {
  ink: "rgb(var(--c-ink))",
  body: "rgb(var(--c-body))",
  sub: "rgb(var(--c-sub))",
  line: "rgb(var(--c-line))",
  lineStrong: "rgb(var(--c-line-strong))",
  well: "rgb(var(--c-well))",
  card: "rgb(var(--c-card))",
  brand: "rgb(var(--c-brand))",
} as const;

/** 数字字体：和 .num 一致 */
export const NUM_FONT =
  '"Smiley Sans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

/** SVG 里可用的安全 id（useId 的冒号等字符不适合放进 url(#...)） */
export function useChartId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/**
 * 柔光滤镜：把图形本身模糊一层垫在下面，透明度压低。
 * 用 userSpaceOnUse 覆盖整个画布，避免平直的折线（包围盒高度为 0）被裁掉。
 */
export function GlowFilter({
  id,
  w,
  h,
  blur = 3,
  strength = 0.55,
}: {
  id: string;
  w: number;
  h: number;
  blur?: number;
  strength?: number;
}) {
  return (
    <filter id={id} filterUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
      <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="b" />
      <feComponentTransfer in="b" result="g">
        <feFuncA type="linear" slope={strength} />
      </feComponentTransfer>
      <feMerge>
        <feMergeNode in="g" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  );
}

/**
 * 图表样式：React 19 会按 href 去重并提升到 <head>，页面上多张图只输出一份。
 *
 * - 动画只在 prefers-reduced-motion: no-preference 下启用；
 * - .cx-draw 依赖 pathLength={1}，只能用在实线上（它会覆盖 strokeDasharray）；
 * - fill-mode 用 backwards，动画结束不残留状态，静态截图和打印都是最终形态；
 * - 打印时把深色主题的变量压成纸面可读的深色值，并去掉光晕滤镜。
 */
const CSS = `
@media (prefers-reduced-motion: no-preference){
  .cx-draw{stroke-dasharray:1;stroke-dashoffset:0;animation:cx-draw 1.1s cubic-bezier(.2,.8,.2,1) backwards}
  .cx-grow-y{transform-box:fill-box;transform-origin:50% 100%;animation:cx-grow-y .7s cubic-bezier(.2,.8,.2,1) backwards}
  .cx-grow-x{transform-box:fill-box;transform-origin:0 50%;animation:cx-grow-x .8s cubic-bezier(.2,.8,.2,1) backwards}
  .cx-fade{animation:cx-fade .6s cubic-bezier(.2,.8,.2,1) backwards}
  .cx-pop{transform-box:fill-box;transform-origin:50% 50%;animation:cx-pop .5s cubic-bezier(.34,1.4,.5,1) backwards}
  .cx-bloom{animation:cx-bloom .9s cubic-bezier(.2,.8,.2,1) backwards}
}
@keyframes cx-draw{from{stroke-dashoffset:1}}
@keyframes cx-grow-y{from{transform:scaleY(0)}}
@keyframes cx-grow-x{from{transform:scaleX(0)}}
@keyframes cx-fade{from{opacity:0}}
@keyframes cx-pop{from{opacity:0;transform:scale(.3)}}
@keyframes cx-bloom{from{opacity:0;transform:scale(.6)}}
@media print{
  .cx-root{
    --c-ink:17 17 17;--c-body:40 40 40;--c-sub:90 90 90;
    --c-line:215 215 215;--c-line-strong:170 170 170;--c-well:238 238 238;--c-card:255 255 255;
    --c-brand:29 78 216;--c-track:13 148 136;
    --c-excellent:4 120 87;--c-good:29 78 216;--c-pass:180 83 9;--c-fail:220 38 38;
  }
  .cx-root [filter]{filter:none!important}
  .cx-root *{animation:none!important}
}
`;

export function ChartStyle() {
  return (
    <style href="tice-chart-style" precedence="default">
      {CSS}
    </style>
  );
}
