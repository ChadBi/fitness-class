import React from "react";
/**
 * 雷达图（纯 SVG，服务端渲染，无依赖）
 *
 * 支持多条序列叠加：个人 vs 班级均值、班级历次批次、多个班级横向对比。
 * 不用图表库的原因：这些页面访问频繁，引入 recharts 要多背 100KB+ 客户端 JS，
 * 而这里只需要静态图形。
 */

export interface RadarSeries {
  /** 图例名称 */
  label: string;
  /** 与 axes 等长，null 表示缺测 */
  values: (number | null)[];
  color: string;
  /** 虚线（用于对比基准，视觉上退到次要层） */
  dashed?: boolean;
  /** 主序列：填充更明显，节点更大 */
  primary?: boolean;
}

interface Props {
  axes: { label: string }[];
  series: RadarSeries[];
  /** 轴上是否显示分值。多序列时默认关闭，否则数字会挤成一团 */
  showValues?: boolean;
}

const W = 360;
const H = 300;
const CX = 180;
const CY = 148;
const R = 86;
const RINGS = [0.25, 0.5, 0.75, 1];

const pt = (ratio: number, i: number, n: number) => {
  const a = (Math.PI * 2 * i) / n - Math.PI / 2;
  return [CX + R * ratio * Math.cos(a), CY + R * ratio * Math.sin(a)] as const;
};

const polygon = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

const clamp01 = (v: number | null | undefined) => Math.min(Math.max((v ?? 0) / 100, 0), 1);

export function RadarChart({ axes, series, showValues }: Props) {
  const n = axes.length;
  if (n < 3 || series.length === 0) return null;

  // 只有一条序列时才在轴旁标分值，否则数字会互相压住
  const withValues = showValues ?? series.length === 1;

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="体质能力雷达图"
      >
        {/* 网格环 */}
        {RINGS.map((ring) => (
          <polygon
            key={ring}
            points={polygon(axes.map((_, i) => pt(ring, i, n)))}
            fill="none"
            stroke={ring === 1 ? "#2A3850" : "#1C2739"}
            strokeWidth={1}
          />
        ))}

        {/* 轴线 */}
        {axes.map((_, i) => {
          const [x, y] = pt(1, i, n);
          return <line key={i} x1={CX} y1={CY} x2={x} y2={y} stroke="#1C2739" strokeWidth={1} />;
        })}

        {/* 序列：先画次要的，主序列压在最上面 */}
        {[...series]
          .sort((a, b) => Number(!!a.primary) - Number(!!b.primary))
          .map((s) => {
            const pts = s.values.map((v, i) => pt(clamp01(v), i, n));
            return (
              <g key={s.label}>
                <polygon
                  points={polygon(pts)}
                  fill={s.color}
                  fillOpacity={s.primary ? 0.16 : 0.07}
                  stroke={s.color}
                  strokeWidth={s.primary ? 2 : 1.5}
                  strokeDasharray={s.dashed ? "4 3" : undefined}
                  strokeLinejoin="round"
                />
                {s.primary &&
                  pts.map(([x, y], i) => (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r={s.values[i] == null ? 2.5 : 3}
                      fill={s.color}
                    />
                  ))}
              </g>
            );
          })}

        {/* 轴标签 */}
        {axes.map((a, i) => {
          const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
          const lx = CX + (R + 20) * Math.cos(ang);
          const ly = CY + (R + 20) * Math.sin(ang);
          const cos = Math.cos(ang);
          const anchor = Math.abs(cos) < 0.25 ? "middle" : cos > 0 ? "start" : "end";
          const dy = Math.sin(ang) > 0.6 ? 10 : Math.sin(ang) < -0.6 ? -2 : 4;
          const main = series.find((s) => s.primary) ?? series[0];
          const v = main.values[i];

          return (
            <g key={i}>
              <text
                x={lx}
                y={ly + dy}
                textAnchor={anchor}
                fontSize={10.5}
                fill="#A9B6CC"
                fontWeight={600}
              >
                {a.label}
              </text>
              {withValues && (
                <text
                  x={lx}
                  y={ly + dy + 12}
                  textAnchor={anchor}
                  fontSize={10}
                  fill={v == null ? "#6C7C95" : "#71829C"}
                >
                  {v == null ? "缺测" : v.toFixed(0)}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* 图例 */}
      {series.length > 1 && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10.5px] text-sub">
          {series.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <span
                className="inline-block h-[3px] w-4 rounded-full"
                style={{
                  backgroundColor: s.dashed ? "transparent" : s.color,
                  borderTop: s.dashed ? `1.5px dashed ${s.color}` : undefined,
                }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** 兼容旧用法的图例（个人页仍在用） */
export function RadarLegend({
  color = "#4C8DFF",
  selfLabel = "本人",
  compareLabel = "班级均值",
}: {
  color?: string;
  selfLabel?: string;
  compareLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-[11px] text-sub">
      <span className="flex items-center gap-1.5">
        <span
          className="inline-block h-[3px] w-4 rounded-full"
          style={{ backgroundColor: color }}
        />
        {selfLabel}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-0 w-4 border-t-[1.5px] border-dashed border-slate-400" />
        {compareLabel}
      </span>
    </div>
  );
}
