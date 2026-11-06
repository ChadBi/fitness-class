import React from "react";
import { C, ChartStyle, GlowFilter, NUM_FONT, chartColor, useChartId } from "./theme";
/**
 * 柱状图（纯 SVG，服务端渲染，无依赖）
 *
 * 用于等级分布这类「少量分类 + 计数」的场景。
 */

export interface BarItem {
  label: string;
  value: number;
  color: string;
}

interface Props {
  items: BarItem[];
  /** 单位，显示在数值后面 */
  unit?: string;
}

const W = 360;
const H = 170;
const PAD = { l: 8, r: 8, t: 26, b: 30 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

export function BarChart({ items, unit = "" }: Props) {
  const uid = useChartId("br");
  if (items.length === 0) return null;

  const max = Math.max(...items.map((i) => i.value), 1);
  const slot = PW / items.length;
  const barW = Math.min(slot * 0.52, 44);

  return (
    <>
      <ChartStyle />
      <svg viewBox={`0 0 ${W} ${H}`} className="cx-root h-auto w-full" role="img" aria-label="等级分布">
        <defs>
          <GlowFilter id={`${uid}-glow`} w={W} h={H} blur={4} strength={0.4} />
        </defs>

        {/* 基线 */}
        <line
          x1={PAD.l}
          y1={PAD.t + PH}
          x2={W - PAD.r}
          y2={PAD.t + PH}
          stroke={C.lineStrong}
          strokeOpacity={0.7}
          strokeWidth={1}
        />

        {items.map((item, i) => {
          const color = chartColor(item.color);
          const cx = PAD.l + slot * i + slot / 2;
          // 0 值也留 2px，让「有这一类但人数为 0」和「没有这一类」看起来一致
          const h = item.value === 0 ? 2 : Math.max((item.value / max) * PH, 4);
          const y = PAD.t + PH - h;

          return (
            <g key={item.label}>
              {/* 柱后的淡轨道：让矮柱也有完整的「满格」参照 */}
              <rect
                x={cx - barW / 2}
                y={PAD.t}
                width={barW}
                height={PH}
                rx={6}
                fill={C.well}
                fillOpacity={0.6}
              />
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx={Math.min(6, h / 2)}
                fill={color}
                fillOpacity={item.value === 0 ? 0.25 : 0.9}
                filter={item.value === 0 ? undefined : `url(#${uid}-glow)`}
                className="cx-grow-y"
                style={{ animationDelay: `${i * 70}ms` }}
              />
              <text
                x={cx}
                y={y - 7}
                textAnchor="middle"
                fontSize={15}
                fill={item.value === 0 ? C.sub : C.ink}
                fontFamily={NUM_FONT}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {item.value}
                {unit}
              </text>
              <text
                x={cx}
                y={H - 11}
                textAnchor="middle"
                fontSize={10.5}
                fill={C.body}
                fontWeight={600}
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </>
  );
}
