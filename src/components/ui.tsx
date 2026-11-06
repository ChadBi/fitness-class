import { gradeBadgeClass } from "@/lib/items";

type Tone = "default" | "good" | "warn" | "bad";

const TONE_TEXT: Record<Tone, string> = {
  default: "text-ink",
  good: "text-grade-excellent",
  warn: "text-grade-pass",
  bad: "text-grade-fail",
};

/** 每格顶部的细色带：默认是主色，其它按语义色 */
const TONE_BAR: Record<Tone, string> = {
  default: "from-brand/70 via-brand/20",
  good: "from-grade-excellent/80 via-grade-excellent/20",
  warn: "from-grade-pass/80 via-grade-pass/20",
  bad: "from-grade-fail/80 via-grade-fail/20",
};

/**
 * 指标卡：数字是主角。
 * 标签压到 10.5px 加字距，数字用得意黑撑大，靠尺度差建立层级。
 */
export function StatCard({
  label,
  value,
  unit,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  unit?: string;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <div className="card relative overflow-hidden px-4 py-3.5">
      <span className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${TONE_BAR[tone]} to-transparent`} />
      <div className="eyebrow">{label}</div>
      <div className={`num mt-2 text-[30px] leading-none ${TONE_TEXT[tone]}`}>
        {value}
        {unit && <span className="ml-0.5 text-[11.5px] font-semibold text-sub">{unit}</span>}
      </div>
      {hint && <div className="mt-2 text-[10.5px] text-sub">{hint}</div>}
    </div>
  );
}

/**
 * 指标条：连体的一整条，靠分隔线切分，而不是四张各自漂浮的卡片。
 * 更像赛场记分牌，也避免了「万物皆卡片」的通用感。
 */
export function StatStrip({
  items,
  className = "",
}: {
  items: Array<{
    label: string;
    value: string | number;
    unit?: string;
    hint?: string;
    tone?: Tone;
  }>;
  className?: string;
}) {
  return (
    <div
      className={`card grid overflow-hidden divide-y divide-line sm:grid-cols-2 md:divide-y-0 ${
        items.length >= 4 ? "md:grid-cols-4" : "md:grid-cols-3"
      } ${className}`}
    >
      {items.map((it, i) => (
        <div
          key={it.label}
          className={`group relative px-5 py-4 transition-colors duration-300 hover:bg-brand/[0.03] ${
            i > 0 ? "md:border-l md:border-line" : ""
          } ${i % 2 === 1 ? "sm:border-l sm:border-line" : ""}`}
        >
          <span
            className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${TONE_BAR[it.tone ?? "default"]} to-transparent opacity-70 transition-opacity duration-300 group-hover:opacity-100`}
          />
          <div className="eyebrow">{it.label}</div>
          <div className={`num mt-2.5 flex items-baseline gap-1 text-[34px] leading-none ${TONE_TEXT[it.tone ?? "default"]}`}>
            {it.value}
            {it.unit && <span className="text-[11.5px] font-semibold text-sub">{it.unit}</span>}
          </div>
          {it.hint && <div className="mt-2 text-[10.5px] leading-snug text-sub">{it.hint}</div>}
        </div>
      ))}
    </div>
  );
}

export function GradeBadge({ grade }: { grade: string | null | undefined }) {
  if (!grade) return <span className="text-[12px] text-slate-400">—</span>;
  return <span className={`tag ${gradeBadgeClass(grade)}`}>{grade}</span>;
}

export function SectionTitle({
  title,
  desc,
  action,
}: {
  title: string;
  desc?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex items-end justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-[3px] h-[15px] w-[3px] shrink-0 rounded-full bg-gradient-to-b from-brand to-brand/30" />
        <div>
          <h2 className="display text-[15.5px] leading-tight text-ink">{title}</h2>
          {desc && <p className="mt-1 text-[11.5px] leading-relaxed text-sub">{desc}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="card relative flex flex-col items-center justify-center overflow-hidden px-6 py-16 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-6 h-40 w-64 -translate-x-1/2 rounded-full bg-glow/10 blur-3xl"
      />
      <div className="relative mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-well">
        <span className="absolute inset-[-6px] rounded-full border border-dashed border-line" />
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round" className="text-sub" aria-hidden="true">
          <path d="M4 7h16M4 12h10M4 17h7" />
        </svg>
      </div>
      <p className="relative text-[13.5px] font-semibold text-ink">{title}</p>
      {desc && <p className="relative mt-1.5 max-w-sm text-[11.5px] leading-relaxed text-sub">{desc}</p>}
    </div>
  );
}
