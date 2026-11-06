import React from "react";
import { C, ChartStyle, GlowFilter, NUM_FONT, useChartId } from "./theme";

/**
 * 失分条形图（纯 SVG，服务端渲染，无依赖）
 *
 * 展示「提分空间」：每项的失分 = 权重% × (100 − 得分) / 100，
 * 按失分降序排列，最上面那行就是最该优先练的。
 *
 * 和雷达图的分工：
 *   雷达图看形状——哪项偏科；
 *   这里看代价——哪项最值钱。权重高的项即使得分不算差，失分也可能比权重低的弱项更多。
 *   例：50 米跑 60 分、权重 20%，失分 8.0；立定跳远 50 分、权重 10%，失分 5.0。
 *   先练 50 米更划算，但雷达图上立定跳远的凹陷看起来更深。
 */

export interface LossRow {
  label: string;
  /** 加权后的失分（分），已按权重折算 */
  loss: number;
  /** 该项原始得分 0–100，用于取等级色 */
  score: number;
}

const W = 640;
const ROW_H = 30;
const PAD = { l: 78, r: 62, t: 6, b: 4 };
const BAR_H = 16;
const BAR_MAX = W - PAD.l - PAD.r;

/** 与单项表格里「得分分布」条同一套等级色 */
function gradeColor(score: number): string {
  if (score >= 90) return "rgb(var(--c-excellent))";
  if (score >= 80) return "rgb(var(--c-good))";
  if (score >= 60) return "rgb(var(--c-pass))";
  return "rgb(var(--c-fail))";
}

export function LossBarChart({ rows }: { rows: LossRow[] }) {
  const uid = useChartId("lb");
  if (rows.length === 0) return null;

  const H = PAD.t + PAD.b + rows.length * ROW_H;
  // 兜底 0.1：全部满分时也不会除零，所有条都是最小宽度
  const max = Math.max(...rows.map((r) => r.loss), 0.1);

  return (
    <>
      <ChartStyle />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="cx-root h-auto w-full"
        role="img"
        aria-label="各项失分排行"
      >
        <defs>
          <GlowFilter id={`${uid}-glow`} w={W} h={H} blur={2.6} strength={0.45} />
        </defs>
        {rows.map((r, i) => {
          const y = PAD.t + i * ROW_H;
          const cy = y + ROW_H / 2;
          // 最小 2px：0 失分也留一条痕迹，和「没有这项」区分开
          const w = Math.max(2, (r.loss / max) * BAR_MAX);
          const shown = r.loss < 0.05 ? "0" : `−${r.loss.toFixed(1)}`;

          return (
            <g key={r.label}>
              <text
                x={PAD.l - 10}
                y={cy + 4}
                textAnchor="end"
                fontSize={11}
                fontWeight={i === 0 ? 700 : 600}
                fill={i === 0 ? C.ink : C.body}
              >
                {r.label}
              </text>

              <rect
                x={PAD.l}
                y={cy - BAR_H / 2}
                width={BAR_MAX}
                height={BAR_H}
                rx={BAR_H / 2}
                fill={C.well}
                stroke={C.line}
                strokeOpacity={0.6}
              />
              <rect
                x={PAD.l}
                y={cy - BAR_H / 2}
                width={w}
                height={BAR_H}
                rx={Math.min(BAR_H / 2, w / 2)}
                fill={gradeColor(r.score)}
                fillOpacity={i === 0 ? 0.95 : 0.8}
                filter={i === 0 ? `url(#${uid}-glow)` : undefined}
                className="cx-grow-x"
                style={{ animationDelay: `${i * 70}ms` }}
              />

              <text
                x={W - PAD.r + 8}
                y={cy + 4.5}
                fontSize={14}
                fill={C.ink}
                fontFamily={NUM_FONT}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {shown}
              </text>
            </g>
          );
        })}
      </svg>
    </>
  );
}
