import type { ClassBriefContent } from "@/lib/ai/brief";
import { CopyButton } from "./copy-button";
import { PrintButton } from "./print-button";

/** 简报正文拼成纯文本，供复制 */
function toPlainText(c: ClassBriefContent, meta: string): string {
  const lines = [meta, "", c.headline, "", c.body];
  if (c.highlights.length) {
    lines.push("", "亮点：");
    c.highlights.forEach((h) => lines.push(`· ${h}`));
  }
  if (c.actions.length) {
    lines.push("", "下一步：");
    c.actions.forEach((a) => lines.push(`· ${a}`));
  }
  return lines.join("\n");
}

export function BriefCard({
  brief,
  meta,
  fallbackReason,
  regenerate,
}: {
  brief: ClassBriefContent;
  /** 服务端渲染的数据摘要行，作为简报的权威数字 */
  meta: string;
  fallbackReason?: string;
  regenerate?: React.ReactNode;
}) {
  const isAI = brief.source === "AI";

  return (
    <div className="card relative overflow-hidden">
      {/* AI 简报左侧一道主色竖光，系统简报不加，靠这一处区分来源 */}
      {isAI && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-gradient-to-b from-brand via-brand/40 to-transparent"
        />
      )}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3 ${
          isAI ? "border-brand-line/70 bg-brand-soft/70" : "border-line bg-well/60"
        }`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`tag gap-1 ${isAI ? "border-brand-line bg-card text-brand" : "border-line bg-card text-sub"}`}
          >
            {isAI && (
              <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" />
              </svg>
            )}
            {isAI ? "AI 简报" : "系统简报"}
          </span>
          <span className="text-[11px] text-sub">{meta}</span>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {regenerate}
          <CopyButton text={toPlainText(brief, meta)} label="复制全文" />
          <PrintButton />
        </div>
      </div>

      {fallbackReason && (
        <div className="flex items-start gap-2 border-b border-grade-line-pass bg-grade-soft-pass px-5 py-2 text-[11.5px] text-grade-pass">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" className="mt-[2px] shrink-0" aria-hidden="true">
            <path d="M12 3l9.5 17h-19z" />
            <path d="M12 10v4.5M12 17.5v.01" />
          </svg>
          {fallbackReason}
        </div>
      )}

      <div className="px-5 py-4">
        <p className="display text-[16.5px] leading-snug">{brief.headline}</p>
        <p className="mt-2.5 max-w-[72ch] text-[13px] leading-[1.9] text-body">{brief.body}</p>

        {(brief.highlights.length > 0 || brief.actions.length > 0) && (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {brief.highlights.length > 0 && (
              <div className="rounded-btn border border-grade-line-excellent bg-grade-soft-excellent/60 px-3.5 py-2.5">
                <p className="mb-1.5 text-[11px] font-bold text-grade-excellent">值得肯定</p>
                <ul className="space-y-1">
                  {brief.highlights.map((h, i) => (
                    <li key={i} className="flex gap-1.5 text-[12px] leading-relaxed text-body">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-grade-excellent" />
                      {h}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {brief.actions.length > 0 && (
              <div className="rounded-btn border border-line bg-well/70 px-3.5 py-2.5">
                <p className="mb-1.5 text-[11px] font-bold text-ink">下一步建议</p>
                <ul className="space-y-1">
                  {brief.actions.map((a, i) => (
                    <li key={i} className="flex gap-1.5 text-[12px] leading-relaxed text-body">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-brand" />
                      {a}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 未生成简报时的占位卡 */
export function BriefEmpty({
  generate,
  enabled,
}: {
  generate: React.ReactNode;
  enabled: boolean;
}) {
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 border-dashed px-5 py-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border border-brand-line bg-brand-soft text-brand"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" />
          </svg>
        </span>
        <div>
          <p className="display text-[14px]">班级体质简报</p>
          <p className="mt-0.5 text-[11.5px] text-sub">
            {enabled
              ? "按本次数据生成一段可直接引用的分析，约 200–300 字"
              : "未配置 AI 密钥，将使用系统模板生成"}
          </p>
        </div>
      </div>
      {generate}
    </div>
  );
}
