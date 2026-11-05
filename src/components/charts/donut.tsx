import React from "react";

/**
 * 环形图（纯 SVG，服务端渲染，无依赖）
 *
 * 用于等级分布：一眼看出四段的比例，比四根横条更「像图」，
 * 中间留白还能放一个总量数字。
 */

export interface DonutSlice {
  label: string;
  value: number;
  /** CSS 颜色值，直接写 var(--...) 或 #hex */
  color: string;
}

interface Props {
  slices: DonutSlice[];
  /** 圆心主数字 */
  centerValue?: string;
  /** 圆心说明 */
  centerLabel?: string;
}

const W = 340;
const H = 190;
const CX = 95;
const CY = 95;
const R = 72;
const INNER = 48;

export function DonutChart({ slices, centerValue, centerLabel }: Props) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  const active = slices.filter((s) => s.value > 0);

  // 一段都没有时画个灰圈，避免空白
  if (total === 0) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="等级分布">
        <circle cx={CX} cy={CY} r={(R + INNER) / 2} fill="none" stroke="rgb(var(--c-line))" strokeWidth={R - INNER} />
        <text x={CX} y={CY} textAnchor="middle" dominantBaseline="middle" fontSize={12} fill="rgb(var(--c-sub))">
          暂无数据
        </text>
      </svg>
    );
  }

  let angle = -Math.PI / 2; // 从 12 点开始
  const arcs = active.map((s) => {
    const sweep = (s.value / total) * Math.PI * 2;
    const a0 = angle;
    const a1 = angle + sweep;
    angle = a1;

    // 占满整圈时圆弧起点终点重合会画不出来，用两段半圆兜住
    if (sweep >= Math.PI * 2 - 0.0001) {
      return { ...s, full: true, d: "" };
    }

    const p = (r: number, a: number) => [CX + r * Math.cos(a), CY + r * Math.sin(a)];
    const [x0, y0] = p(R, a0);
    const [x1, y1] = p(R, a1);
    const [x2, y2] = p(INNER, a1);
    const [x3, y3] = p(INNER, a0);
    const large = sweep > Math.PI ? 1 : 0;

    return {
      ...s,
      full: false,
      d: `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${INNER},${INNER} 0 ${large} 0 ${x3},${y3} Z`,
    };
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="等级分布">
      {arcs.map((a) =>
        a.full ? (
          <circle
            key={a.label}
            cx={CX}
            cy={CY}
            r={(R + INNER) / 2}
            fill="none"
            stroke={a.color}
            strokeWidth={R - INNER}
          />
        ) : (
          <path key={a.label} d={a.d} fill={a.color} />
        )
      )}

      {centerValue && (
        <text
          x={CX}
          y={CY - 4}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={22}
          fontWeight={700}
          fill="rgb(var(--c-ink))"
        >
          {centerValue}
        </text>
      )}
      {centerLabel && (
        <text x={CX} y={CY + 16} textAnchor="middle" fontSize={10} fill="rgb(var(--c-sub))">
          {centerLabel}
        </text>
      )}

      {/* 图例 */}
      {slices.map((s, i) => {
        const y = 44 + i * 26;
        const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
        return (
          <g key={s.label}>
            <rect x={196} y={y - 6} width={9} height={9} rx={2} fill={s.color} />
            <text x={212} y={y + 2} fontSize={11} fill="rgb(var(--c-body))">
              {s.label}
            </text>
            <text x={W - 8} y={y + 2} fontSize={11} fontWeight={600} fill="rgb(var(--c-ink))" textAnchor="end">
              {s.value}
              <tspan fontSize={9} fontWeight={400} fill="rgb(var(--c-sub))">
                {"  "}
                {pct}%
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}
