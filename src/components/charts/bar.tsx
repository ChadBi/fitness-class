import React from "react";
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
const PAD = { l: 8, r: 8, t: 22, b: 30 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

export function BarChart({ items, unit = "" }: Props) {
  if (items.length === 0) return null;

  const max = Math.max(...items.map((i) => i.value), 1);
  const slot = PW / items.length;
  const barW = Math.min(slot * 0.52, 44);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="等级分布">
      {/* 基线 */}
      <line
        x1={PAD.l}
        y1={PAD.t + PH}
        x2={W - PAD.r}
        y2={PAD.t + PH}
        stroke="#1C2739"
        strokeWidth={1}
      />

      {items.map((item, i) => {
        const cx = PAD.l + slot * i + slot / 2;
        // 0 值也留 2px，让「有这一类但人数为 0」和「没有这一类」看起来一致
        const h = item.value === 0 ? 2 : Math.max((item.value / max) * PH, 4);
        const y = PAD.t + PH - h;

        return (
          <g key={item.label}>
            <rect
              x={cx - barW / 2}
              y={y}
              width={barW}
              height={h}
              rx={3}
              fill={item.color}
              fillOpacity={item.value === 0 ? 0.25 : 0.85}
            />
            <text
              x={cx}
              y={y - 6}
              textAnchor="middle"
              fontSize={11}
              fontWeight={700}
              fill={item.value === 0 ? "#6C7C95" : "#E9EEF8"}
            >
              {item.value}
              {unit}
            </text>
            <text
              x={cx}
              y={H - 11}
              textAnchor="middle"
              fontSize={10.5}
              fill="#A9B6CC"
              fontWeight={600}
            >
              {item.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
