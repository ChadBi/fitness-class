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
    <div className="card overflow-hidden">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3 ${
          isAI ? "border-brand-line bg-brand-soft" : "border-line bg-canvas"
        }`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`tag ${isAI ? "border-brand-line bg-card text-brand-dark" : "border-line bg-card text-sub"}`}
          >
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
        <div className="border-b border-grade-line-pass bg-grade-soft-pass px-5 py-2 text-[11.5px] text-grade-pass">
          {fallbackReason}
        </div>
      )}

      <div className="px-5 py-4">
        <p className="text-[15px] font-bold leading-snug text-ink">{brief.headline}</p>
        <p className="mt-2.5 text-[13px] leading-[1.9] text-body">{brief.body}</p>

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
              <div className="rounded-btn border border-line bg-canvas px-3.5 py-2.5">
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
    <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div>
        <p className="text-[13px] font-bold text-ink">班级体质简报</p>
        <p className="mt-0.5 text-[11.5px] text-sub">
          {enabled
            ? "按本次数据生成一段可直接引用的分析，约 200–300 字"
            : "未配置 AI 密钥，将使用系统模板生成"}
        </p>
      </div>
      {generate}
    </div>
  );
}
