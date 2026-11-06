import React from "react";
import { C, ChartStyle, GlowFilter, chartColor, useChartId } from "./theme";

/**
 * 分组柱状图（纯 SVG，服务端渲染，无依赖）
 *
 * 用于男女分项对比：每个项目两根柱子并排，
 * 一眼看出同一项上男女差多少。
 */

export interface GroupedBarRow {
  label: string;
  /** 第一组的值（0–100） */
  a: number | null;
  /** 第二组的值（0–100） */
  b: number | null;
}

interface Props {
  rows: GroupedBarRow[];
  labelA: string;
  labelB: string;
  colorA?: string;
  colorB?: string;
}

const W = 340;
const H = 200;
const PAD = { l: 10, r: 10, t: 26, b: 42 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
/** 纵轴固定 0–100，分数可比 */
const yOf = (v: number) => PAD.t + PH - (v / 100) * PH;

export function GroupedBarChart({
  rows,
  labelA,
  labelB,
  colorA = "rgb(var(--c-brand))",
  colorB = "rgb(var(--c-track))",
}: Props) {
  const uid = useChartId("gb");
  const cA = chartColor(colorA);
  const cB = chartColor(colorB);
  const n = rows.length || 1;
  const slot = PW / n;
  const barW = Math.min(14, (slot - 10) / 2);
  const rx = Math.min(4, barW / 2);

  return (
    <>
      <ChartStyle />
      <svg viewBox={`0 0 ${W} ${H}`} className="cx-root h-auto w-full" role="img" aria-label="男女分项对比">
        <defs>
          <GlowFilter id={`${uid}-glow`} w={W} h={H} blur={2.6} strength={0.4} />
        </defs>

        {/* 基线 */}
        <line
          x1={PAD.l}
          y1={PAD.t + PH}
          x2={W - PAD.r}
          y2={PAD.t + PH}
          stroke={C.lineStrong}
          strokeOpacity={0.7}
        />

        {/* 60 / 80 参考线 */}
        {[60, 80].map((v) => (
          <g key={v}>
            <line
              x1={PAD.l}
              y1={yOf(v)}
              x2={W - PAD.r}
              y2={yOf(v)}
              stroke={C.lineStrong}
              strokeOpacity={0.55}
              strokeDasharray="3 3"
            />
            <text
              x={PAD.l}
              y={yOf(v) - 3}
              fontSize={8}
              fill={C.sub}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {v}
            </text>
          </g>
        ))}

        <g filter={`url(#${uid}-glow)`}>
          {rows.map((r, i) => {
            const cx = PAD.l + slot * i + slot / 2;
            const ax = cx - barW - 1.5;
            const bx = cx + 1.5;
            return (
              <g key={r.label}>
                {r.a != null && (
                  <rect
                    x={ax}
                    y={yOf(r.a)}
                    width={barW}
                    height={Math.max(1, PAD.t + PH - yOf(r.a))}
                    rx={rx}
                    fill={cA}
                    className="cx-grow-y"
                    style={{ animationDelay: `${i * 50}ms` }}
                  />
                )}
                {r.b != null && (
                  <rect
                    x={bx}
                    y={yOf(r.b)}
                    width={barW}
                    height={Math.max(1, PAD.t + PH - yOf(r.b))}
                    rx={rx}
                    fill={cB}
                    className="cx-grow-y"
                    style={{ animationDelay: `${i * 50 + 40}ms` }}
                  />
                )}
              </g>
            );
          })}
        </g>

        {rows.map((r, i) => {
          const cx = PAD.l + slot * i + slot / 2;
          const ax = cx - barW - 1.5;
          const bx = cx + 1.5;
          return (
            <g key={r.label}>
              {r.a != null && (
                <text
                  x={ax + barW / 2}
                  y={yOf(r.a) - 4}
                  textAnchor="middle"
                  fontSize={8.5}
                  fill={C.body}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {r.a.toFixed(0)}
                </text>
              )}
              {r.b != null && (
                <text
                  x={bx + barW / 2}
                  y={yOf(r.b) - 4}
                  textAnchor="middle"
                  fontSize={8.5}
                  fill={C.body}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {r.b.toFixed(0)}
                </text>
              )}
              <text x={cx} y={H - 24} textAnchor="middle" fontSize={9} fill={C.sub}>
                {r.label}
              </text>
            </g>
          );
        })}

        {/* 图例 */}
        <g>
          <rect x={PAD.l} y={H - 12} width={8} height={8} rx={4} fill={cA} />
          <text x={PAD.l + 12} y={H - 5} fontSize={9} fill={C.sub}>
            {labelA}
          </text>
          <rect x={PAD.l + 52} y={H - 12} width={8} height={8} rx={4} fill={cB} />
          <text x={PAD.l + 64} y={H - 5} fontSize={9} fill={C.sub}>
            {labelB}
          </text>
        </g>
      </svg>
    </>
  );
}
