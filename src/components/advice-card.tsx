import type { AdviceContent } from "@/lib/ai/types";
import { PrintButton } from "./print-button";
import { Sk } from "./skeleton";

/**
 * 建议卡片加载态。
 * AI 生成要 10 秒以上，不能让它挡住页面其余部分，
 * 所以内容区先出这个骨架，正文随后流式到达。
 */
export function AdviceSkeleton({ hint = "正在生成训练建议…" }: { hint?: string }) {
  return (
    <div className="card p-5" aria-busy="true">
      <div className="flex items-center justify-between">
        <Sk className="h-3.5 w-28" />
        <Sk className="h-6 w-20" />
      </div>
      <p className="mt-2 text-[11.5px] text-sub">{hint}</p>
      <Sk className="mt-4 h-3.5 w-2/3" />
      <div className="mt-5 space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Sk key={i} className="h-2.5 w-full" />
        ))}
        <Sk className="h-2.5 w-4/5" />
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-btn border border-line p-3">
            <Sk className="h-2.5 w-16" />
            <Sk className="mt-2 h-2.5 w-full" />
            <Sk className="mt-1.5 h-2.5 w-2/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdviceCard({
  advice,
  fromCache,
  fallbackReason,
  regenerate,
}: {
  advice: AdviceContent;
  fromCache: boolean;
  fallbackReason?: string;
  regenerate?: React.ReactNode;
}) {
  const isAI = advice.source === "AI";

  return (
    <div className="space-y-3">
      {/* 来源提示 */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-card border px-4 py-2.5 ${
          isAI ? "border-brand-line bg-brand-soft" : "border-line bg-canvas"
        }`}
      >
        <div className="flex items-center gap-2 text-[11.5px]">
          <span
            className={`tag ${
              isAI ? "border-brand-line bg-card text-brand-dark" : "border-line bg-card text-sub"
            }`}
          >
            {isAI ? "AI 生成" : "内置模板"}
          </span>
          <span className="text-sub">
            {isAI
              ? "由 DeepSeek 根据本次成绩生成"
              : "未启用 AI 或调用失败时使用内置模板，内容同样按薄弱项匹配"}
            {fromCache && " · 已缓存"}
          </span>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {regenerate}
          <PrintButton label="打印" />
        </div>
      </div>

      {fallbackReason && (
        <div className="rounded-btn border border-grade-line-pass bg-grade-soft-pass px-3 py-2 text-[11.5px] text-grade-pass">
          {fallbackReason}
        </div>
      )}

      {/* 总评 */}
      <div className="card p-4">
        <p className="text-[13px] leading-relaxed text-body">{advice.summary}</p>
      </div>

      {/* 薄弱项诊断 */}
      {advice.weaknesses.length > 0 && (
        <div className="card overflow-hidden">
          <div className="border-b border-line px-4 py-2.5">
            <h3 className="text-[12.5px] font-bold text-ink">问题诊断</h3>
          </div>
          <div className="divide-y divide-line">
            {advice.weaknesses.map((w, i) => (
              <div key={`${w.item}-${i}`} className="px-4 py-3">
                <div className="mb-1 flex items-center gap-2">
                  <span className="tag border-grade-line-pass bg-grade-soft-pass text-grade-pass">{w.name}</span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-body">{w.diagnosis}</p>
                {w.goal && (
                  <p className="mt-1.5 text-[12px] leading-relaxed text-sub">
                    <b className="text-ink">目标：</b>
                    {w.goal}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 训练计划 */}
      <div className="card overflow-hidden">
        <div className="border-b border-line px-4 py-2.5">
          <h3 className="text-[12.5px] font-bold text-ink">训练安排</h3>
        </div>
        <div className="divide-y divide-line">
          {advice.plan.map((p, i) => (
            <div key={i} className="px-4 py-3">
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <span className="text-[12.5px] font-bold text-brand-dark">{p.week}</span>
                <span className="text-[11.5px] text-sub">{p.focus}</span>
              </div>
              <table className="w-full">
                <tbody>
                  {p.drills.map((d, j) => (
                    <tr key={j} className="border-t border-line first:border-t-0">
                      <td className="w-[110px] py-1.5 pr-2 align-top text-[12px] font-medium text-ink">
                        {d.name}
                      </td>
                      <td className="py-1.5 pr-2 align-top text-[12px] text-body">{d.detail}</td>
                      <td className="w-[72px] py-1.5 align-top text-right text-[11px] text-sub">
                        {d.freq}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      {/* 要点 + 注意 */}
      <div className="grid gap-3 md:grid-cols-2">
        {advice.keyPoints.length > 0 && (
          <div className="card p-4">
            <h3 className="mb-2 text-[12.5px] font-bold text-ink">关键要点</h3>
            <ul className="space-y-1.5">
              {advice.keyPoints.map((k, i) => (
                <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-body">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand" />
                  {k}
                </li>
              ))}
            </ul>
          </div>
        )}
        {advice.cautions.length > 0 && (
          <div className="card p-4">
            <h3 className="mb-2 text-[12.5px] font-bold text-ink">注意事项</h3>
            <ul className="space-y-1.5">
              {advice.cautions.map((c, i) => (
                <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-body">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-grade-pass" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-sub">
        本建议由系统根据本次体测成绩生成，仅供参考，不替代专业指导。如有身体不适请停止训练并告知老师或就医。
      </p>
    </div>
  );
}
