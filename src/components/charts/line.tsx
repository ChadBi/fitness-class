import React from "react";
import { C, ChartStyle, GlowFilter, NUM_FONT, chartColor, useChartId } from "./theme";
/**
 * 折线图（纯 SVG，服务端渲染，无依赖）
 *
 * 用于「历次总分趋势」。Y 轴固定 0–100，方便跨批次横向比较；
 * 60 / 80 两条参考线分别对应达标线和评优线。
 */

export interface LinePoint {
  label: string;
  /** 0–100，null 表示该批次免测或无成绩 */
  value: number | null;
}

interface Ref {
  value: number;
  label: string;
  color: string;
}

interface Props {
  points: LinePoint[];
  refs?: Ref[];
  color?: string;
}

const W = 640;
const H = 220;
const PAD = { l: 38, r: 18, t: 20, b: 38 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;

export function LineChart({ points, refs = [], color = "rgb(var(--c-brand))" }: Props) {
  const uid = useChartId("ln");
  const stroke = chartColor(color);
  const n = points.length;
  if (n === 0) return null;

  /**
   * Y 轴范围自适应。
   * 原来固定 0–100，两次体测差 2 分时线几乎是平的，看不出趋势；
   * 现在按数据范围取整到 10 的倍数，上下各留 5 分余量，再夹到 [0,100]。
   */
  const vals = points.map((p) => p.value).filter((v): v is number => v != null);
  const rawLo = vals.length ? Math.min(...vals) : 0;
  const rawHi = vals.length ? Math.max(...vals) : 100;
  const lo = Math.max(0, Math.min(Math.floor((rawLo - 5) / 10) * 10, 80));
  const hi = Math.min(100, Math.max(Math.ceil((rawHi + 5) / 10) * 10, lo + 20));
  const span = hi - lo || 1;

  const yOf = (v: number) => PAD.t + PH - ((v - lo) / span) * PH;
  // 网格刻度：范围窄时按 10 一格，宽时按 20
  const step = span <= 30 ? 5 : span <= 60 ? 10 : 20;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 0.001; v += step) ticks.push(Math.round(v));

  // 只有一个点时居中显示，避免斜线画到边上
  const xOf = (i: number) => (n === 1 ? PAD.l + PW / 2 : PAD.l + (PW * i) / (n - 1));

  const valid = points
    .map((p, i) => ({ ...p, i }))
    .filter((p): p is LinePoint & { i: number; value: number } => p.value != null);

  const path = valid.map((p, k) => `${k === 0 ? "M" : "L"}${xOf(p.i)},${yOf(p.value)}`).join(" ");

  // 面积只画连续的段，断点处不连线（避免把缺测画成 0 分）
  const segments: Array<Array<{ i: number; value: number }>> = [];
  let cur: Array<{ i: number; value: number }> = [];
  points.forEach((p, i) => {
    if (p.value == null) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else {
      cur.push({ i, value: p.value });
    }
  });
  if (cur.length) segments.push(cur);

  const areaPath = segments
    .filter((s) => s.length >= 3)
    .map((s) => {
      const line = s.map((p, k) => `${k === 0 ? "M" : "L"}${xOf(p.i)},${yOf(p.value)}`).join(" ");
      return `${line} L${xOf(s[s.length - 1].i)},${yOf(lo)} L${xOf(s[0].i)},${yOf(lo)} Z`;
    })
    .join(" ");

  const last = valid[valid.length - 1];

  return (
    <>
      <ChartStyle />
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="cx-root h-auto w-full overflow-visible"
        role="img"
        aria-label="历次总分趋势"
      >
        <defs>
          <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.24} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0} />
          </linearGradient>
          <GlowFilter id={`${uid}-glow`} w={W} h={H} blur={3.2} strength={0.6} />
        </defs>

        {/* 横向网格：发丝线，退到背景 */}
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.l}
              y1={yOf(v)}
              x2={W - PAD.r}
              y2={yOf(v)}
              stroke={C.line}
              strokeOpacity={v === lo ? 0.9 : 0.5}
              strokeWidth={1}
            />
            <text
              x={PAD.l - 8}
              y={yOf(v) + 3.5}
              textAnchor="end"
              fontSize={9.5}
              fill={C.sub}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {v}
            </text>
          </g>
        ))}

        {/* 参考线 */}
        {refs.filter((r) => r.value >= lo && r.value <= hi).map((r) => {
          const rc = chartColor(r.color);
          return (
            <g key={r.label}>
              <line
                x1={PAD.l}
                y1={yOf(r.value)}
                x2={W - PAD.r}
                y2={yOf(r.value)}
                stroke={rc}
                strokeWidth={1}
                strokeDasharray="4 4"
                opacity={0.5}
              />
              <text
                x={W - PAD.r}
                y={yOf(r.value) - 5}
                textAnchor="end"
                fontSize={9}
                fontWeight={600}
                fill={rc}
                opacity={0.9}
              >
                {r.label} {r.value}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${uid}-area)`} className="cx-fade" />}
        {n > 1 && valid.length > 1 && (
          <path
            d={path}
            fill="none"
            stroke={stroke}
            strokeWidth={2.25}
            strokeLinejoin="round"
            strokeLinecap="round"
            pathLength={1}
            filter={`url(#${uid}-glow)`}
            className="cx-draw"
          />
        )}

        {valid.map((p, k) => {
          const isLast = p === last;
          return (
            <g key={p.i} className="cx-fade" style={{ animationDelay: `${300 + k * 80}ms` }}>
              {isLast && (
                <circle cx={xOf(p.i)} cy={yOf(p.value)} r={8} fill={stroke} fillOpacity={0.16} />
              )}
              <circle
                cx={xOf(p.i)}
                cy={yOf(p.value)}
                r={isLast ? 4 : 3.25}
                fill={C.card}
                stroke={stroke}
                strokeWidth={2}
              />
              <text
                x={xOf(p.i)}
                y={yOf(p.value) - (isLast ? 13 : 10)}
                textAnchor="middle"
                fontSize={isLast ? 13 : 10.5}
                fill={isLast ? C.ink : C.body}
                fontFamily={NUM_FONT}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {p.value.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* X 轴标签：点多时隔一个显示，避免挤在一起 */}
        {points.map((p, i) => {
          const show = n <= 6 || i % Math.ceil(n / 6) === 0 || i === n - 1;
          if (!show) return null;
          return (
            <text
              key={i}
              x={xOf(i)}
              y={H - 14}
              textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
              fontSize={9.5}
              fill={C.sub}
            >
              {p.label}
            </text>
          );
        })}
      </svg>
    </>
  );
}
