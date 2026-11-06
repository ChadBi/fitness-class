"use client";

/**
 * 训练结束报告。
 *
 * 三条原则：
 *  1. 分数**不做任何美化夹取**。动作不合格就是不合格，
 *     把总分夹到 70–85 是欺骗学生（原 AIPE 系统就是这么干的）。
 *  2. 每个维度都能说清「怎么算的」，反馈里带实测数值。
 *  3. 显著标注「试验性」，与国标成绩彻底分开，避免被当成体测分数。
 */

import { useState } from "react";
import { LineChart } from "@/components/charts/line";
import { RadarChart } from "@/components/charts/radar";
import { JOINT_MAP } from "@/lib/pose/angles";
import { DIMENSION_KEYS, DIMENSION_LABELS, experimentalBand } from "@/lib/pose/scoring-config";
import { formatClock } from "@/lib/pose/live";
import type { ScoreResult, SegmentScore } from "@/lib/pose/types";
import { EXPERIMENTAL_NOTICE } from "@/lib/pose/config";

export interface SessionReportProps {
  result: ScoreResult;
  /** 历次总分，用于趋势对比 */
  history?: { label: string; value: number | null }[];
  /** 保存状态 */
  saveState?: "idle" | "saving" | "saved" | "failed";
  saveMessage?: string | null;
  onRetrySave?: () => void;
}

export function SessionReport({
  result,
  history = [],
  saveState = "idle",
  saveMessage,
  onRetrySave,
}: SessionReportProps) {
  if (!result.scored) {
    return (
      <div className="space-y-3">
        <div className="card border-grade-line-pass px-5 py-4">
          <div className="text-[13px] font-semibold text-grade-pass">本次不评分</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-body">{result.reason}</p>
          <ul className="mt-2.5 space-y-1 text-[12px] text-sub">
            <li>· 站在离镜头 2.5–3 米处，确保头到脚都在画面内</li>
            <li>· 正面朝向镜头，不要在逆光位置</li>
            <li>· 关闭其他占用摄像头的程序</li>
          </ul>
        </div>
        <p className="text-[11.5px] leading-relaxed text-sub">{EXPERIMENTAL_NOTICE}</p>
      </div>
    );
  }

  const band = experimentalBand(result.totalScore);
  const tone =
    result.totalScore >= 85
      ? "text-grade-excellent"
      : result.totalScore >= 70
        ? "text-brand"
        : result.totalScore >= 55
          ? "text-grade-pass"
          : "text-grade-fail";

  return (
    <div className="space-y-3">
      {/* 总分 */}
      <div className="card relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_90%_at_0%_0%,rgb(var(--c-glow)/0.15),transparent_55%)] print:hidden"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/60 to-transparent print:hidden"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-4 px-5 pb-5 pt-4">
          <div>
            <div className="eyebrow">
              试验性总分
            </div>
            <div className={`num mt-2 text-[64px] leading-[0.85] tracking-[-0.02em] sm:text-[72px] ${tone}`}>
              {result.totalScore.toFixed(1)}
              <span className="ml-1.5 text-[14px] font-semibold tracking-normal text-sub">/ 100</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="tag border-brand-line bg-brand-soft text-brand">{band}</span>
              {result.confidence === "low" && (
                <span className="tag border-grade-line-pass bg-grade-soft-pass text-grade-pass">
                  有效帧偏低，结果仅供参考
                </span>
              )}
            </div>
          </div>

          <dl className="grid w-full grid-cols-3 overflow-hidden rounded-btn border border-line bg-well/70 text-[12px] sm:w-auto sm:min-w-[300px]">
            <div className="px-3 py-2.5">
              <dt className="eyebrow">有效帧</dt>
              <dd className="num mt-1 text-[20px] leading-none text-ink">{Math.round(result.validFrameRatio * 100)}%</dd>
            </div>
            <div className="border-l border-line px-3 py-2.5">
              <dt className="eyebrow">动作覆盖</dt>
              <dd className="num mt-1 text-[20px] leading-none text-ink">{Math.round(result.coverage * 100)}%</dd>
            </div>
            <div className="border-l border-line px-3 py-2.5">
              <dt className="eyebrow">用时比</dt>
              <dd className="num mt-1 text-[20px] leading-none text-ink">{result.durationRatio.toFixed(2)}×</dd>
            </div>
          </dl>
        </div>
      </div>

      <p className="notice border-line bg-well/70 text-[11.5px] font-normal leading-relaxed text-sub">
        {EXPERIMENTAL_NOTICE}
      </p>

      {/* 五维 */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="card px-4 py-4">
          <div className="eyebrow">
            各维度得分
          </div>
          <RadarChart
            axes={DIMENSION_KEYS.map((k) => ({ label: DIMENSION_LABELS[k] }))}
            series={[
              {
                label: "本次",
                values: DIMENSION_KEYS.map((k) => result.dimensions[k]),
                color: "rgb(var(--c-brand))",
                primary: true,
              },
            ]}
            showValues
          />
        </div>

        <div className="card px-4 py-4">
          <div className="eyebrow">
            维度明细
          </div>
          <ul className="mt-3 space-y-3">
            {DIMENSION_KEYS.map((k) => (
              <li key={k}>
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="text-body">{DIMENSION_LABELS[k]}</span>
                  <span className="num text-[17px] leading-none text-ink">{result.dimensions[k].toFixed(1)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-well ring-1 ring-inset ring-line/60">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-dark to-brand shadow-[0_0_10px_rgb(var(--c-glow)/0.55)]"
                    style={{ width: `${Math.max(0, Math.min(100, result.dimensions[k]))}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2.5 text-[11px] leading-relaxed text-sub">
            权重：姿态 35% · 幅度 20% · 协调 15% · 完整 15% · 节奏 15%
          </p>
        </div>
      </div>

      {/* 反馈 */}
      <div className="card px-4 py-4">
        <div className="eyebrow">主要问题与建议</div>
        <ul className="mt-2.5 space-y-2">
          {result.feedback.map((f) => (
            <li key={f.code} className="flex gap-2.5 text-[12.5px] leading-relaxed">
              <span
                className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${
                  f.level === "bad"
                    ? "bg-grade-fail"
                    : f.level === "warn"
                      ? "bg-grade-pass"
                      : f.level === "good"
                        ? "bg-grade-excellent"
                        : "bg-sub"
                }`}
              />
              <span className="text-body">
                {f.text}
                <span className="ml-1.5 text-[11px] text-sub">
                  （实测 {f.metric}
                  {f.metricUnit}）
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* 分段 */}
      {result.segments.length > 0 && (
        <div className="card overflow-hidden">
          <div className="eyebrow border-b border-line px-4 py-3">
            逐段得分
          </div>
          <SegmentTimeline segments={result.segments} />
          <div className="overflow-x-auto">
          <table className="w-full min-w-[440px]">
            <thead>
              <tr>
                <th className="th">段落</th>
                <th className="th">时间</th>
                <th className="th">得分</th>
                <th className="th">主要偏差</th>
              </tr>
            </thead>
            <tbody>
              {result.segments.map((s, i) => (
                <tr key={`${s.name}-${i}`}>
                  <td className="td text-ink">{s.name}</td>
                  <td className="td num text-sub">
                    {formatClock(s.startMs)}–{formatClock(s.endMs)}
                  </td>
                  <td className={`td num text-[15px] ${segTone(s.score).text}`}>
                    {s.score.toFixed(1)}
                  </td>
                  <td className="td">
                    {s.worstJoint
                      ? `${JOINT_MAP[s.worstJoint]?.label ?? s.worstJoint} 平均差 ${s.worstJointDeviation}°`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* 关节明细 */}
      {result.jointDeviations.length > 0 && (
        <div className="card overflow-hidden">
          <div className="eyebrow border-b border-line px-4 py-3">
            关节偏差明细（学生 − 标准）
          </div>
          <div className="overflow-x-auto">
          <table className="w-full min-w-[420px]">
            <thead>
              <tr>
                <th className="th">关节</th>
                <th className="th">平均绝对偏差</th>
                <th className="th">方向</th>
                <th className="th">样本帧</th>
              </tr>
            </thead>
            <tbody>
              {result.jointDeviations.map((d) => (
                <tr key={d.joint}>
                  <td className="td text-ink">{JOINT_MAP[d.joint]?.label ?? d.joint}</td>
                  <td className="td num">{d.meanAbs.toFixed(1)}°</td>
                  <td className="td text-sub">
                    {d.meanSigned < 0 ? "角度偏小" : d.meanSigned > 0 ? "角度偏大" : "基本一致"}
                  </td>
                  <td className="td num text-sub">{d.samples}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* 历史趋势 */}
      {history.length >= 2 && (
        <div className="card px-3 pb-2 pt-4 sm:px-4">
          <div className="eyebrow px-1">
            历史训练趋势
          </div>
          <LineChart points={history} color="rgb(var(--c-brand))" />
        </div>
      )}

      {/* 保存状态 */}
      <div className="flex flex-wrap items-center gap-3">
        {saveState === "saving" && (
          <span className="text-[12px] text-sub">正在保存训练记录…</span>
        )}
        {saveState === "saved" && (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-grade-excellent">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-grade-excellent shadow-[0_0_6px_currentColor]" />
            训练记录已保存
          </span>
        )}
        {saveState === "failed" && (
          <>
            <span className="text-[12px] text-grade-fail">
              记录保存失败{saveMessage ? `：${saveMessage}` : ""}
            </span>
            {onRetrySave && (
              <button type="button" className="btn-ghost" onClick={onRetrySave}>
                重试保存
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 段得分的语义色（≥85 / ≥70 / ≥60 / <60）。类名必须是字面量，Tailwind 才扫得到。
 * 只配色不配「优秀 / 及格」字样：这是试验性训练分，不能和国标等级混淆。
 */
function segTone(score: number): { text: string; bar: string } {
  if (score >= 85) return { text: "text-grade-excellent", bar: "bg-grade-excellent" };
  if (score >= 70) return { text: "text-grade-good", bar: "bg-grade-good" };
  if (score >= 60) return { text: "text-grade-pass", bar: "bg-grade-pass" };
  return { text: "text-grade-fail", bar: "bg-grade-fail" };
}

const TONE_LEGEND = [
  { label: "≥85", bar: "bg-grade-excellent" },
  { label: "≥70", bar: "bg-grade-good" },
  { label: "≥60", bar: "bg-grade-pass" },
  { label: "<60", bar: "bg-grade-fail" },
];

/**
 * 逐段得分时间轴：每段宽度按时长比例，颜色按得分。
 * 悬停 / 键盘聚焦 / 轻点某段时，下方读数显示该段；否则默认显示得分最低的一段，
 * 学生第一眼就能看到「哪一段最该练」。颜色之外还有文字读数，黑白打印也能读。
 */
function SegmentTimeline({ segments }: { segments: SegmentScore[] }) {
  const [active, setActive] = useState<number | null>(null);

  const start = segments[0]?.startMs ?? 0;
  const end = segments[segments.length - 1]?.endMs ?? start;
  let weakest = 0;
  segments.forEach((s, i) => {
    if (s.score < segments[weakest].score) weakest = i;
  });
  const shown = active ?? weakest;
  const cur = segments[shown];
  const curTone = segTone(cur.score);

  return (
    <div className="border-b border-line px-4 pb-3.5 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-ink">逐段得分时间轴</span>
        <span className="flex items-center gap-2.5 text-[10.5px] text-sub" aria-hidden="true">
          {TONE_LEGEND.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1">
              <span className={`h-2 w-2 rounded-[2px] ${l.bar}`} />
              <span className="num">{l.label}</span>
            </span>
          ))}
        </span>
      </div>

      <ol
        className="mt-2.5 flex h-7 gap-[3px]"
        aria-label="逐段得分时间轴"
        onMouseLeave={() => setActive(null)}
      >
        {segments.map((s, i) => {
          const tone = segTone(s.score);
          const span = Math.max(1, s.endMs - s.startMs);
          const dim = active !== null && active !== i;
          return (
            <li
              key={`${s.name}-${i}`}
              tabIndex={0}
              title={`${s.name} · ${s.score.toFixed(1)} 分`}
              aria-label={`${s.name}，${formatClock(s.startMs)} 至 ${formatClock(s.endMs)}，${s.score.toFixed(1)} 分`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(i)}
              style={{ flexGrow: span, flexBasis: 0 }}
              className={`min-w-[6px] cursor-default rounded-[4px] outline-none transition-[opacity,transform] duration-200 ease-out first:rounded-l-[7px] last:rounded-r-[7px] focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-card ${tone.bar} ${
                dim ? "opacity-35" : "opacity-90"
              } ${active === i || (active === null && i === weakest) ? "scale-y-110" : ""}`}
            />
          );
        })}
      </ol>

      <div className="mt-1 flex justify-between text-[10.5px] text-sub">
        <span className="num">{formatClock(start)}</span>
        <span className="num">{formatClock(end)}</span>
      </div>

      {/* 不加 aria-live：键盘聚焦时各段自己的 aria-label 已经播报，再播一遍是重复 */}
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12px]">
        <span className="text-sub">{active === null ? "得分最低" : "当前段"}</span>
        <span className="font-semibold text-ink">{cur.name}</span>
        <span className="num text-sub">
          {formatClock(cur.startMs)}–{formatClock(cur.endMs)}
        </span>
        <span className={`num text-[15px] leading-none ${curTone.text}`}>
          {cur.score.toFixed(1)}
          <span className="ml-0.5 text-[11px] text-sub">分</span>
        </span>
      </p>
    </div>
  );
}
