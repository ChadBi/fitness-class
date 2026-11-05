import { gradeBadgeClass } from "@/lib/items";

/**
 * 指标卡：数字是主角。
 * 标签压到 10.5px 加字距，数字用得意黑撑到 28px，靠尺度差建立层级。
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
  tone?: "default" | "good" | "warn" | "bad";
}) {
  const toneClass =
    tone === "good"
      ? "text-grade-excellent"
      : tone === "warn"
      ? "text-grade-pass"
      : tone === "bad"
      ? "text-grade-fail"
      : "text-ink";
  return (
    <div className="card px-3.5 py-3">
      <div className="text-[10.5px] font-semibold tracking-[0.04em] text-sub">{label}</div>
      <div className={`num mt-1.5 text-[28px] leading-none ${toneClass}`}>
        {value}
        {unit && <span className="ml-0.5 text-[11.5px] font-semibold text-sub">{unit}</span>}
      </div>
      {hint && <div className="mt-1.5 text-[10.5px] text-sub">{hint}</div>}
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
    tone?: "default" | "good" | "warn" | "bad";
  }>;
  className?: string;
}) {
  const toneClass = (tone?: string) =>
    tone === "good"
      ? "text-grade-excellent"
      : tone === "warn"
      ? "text-grade-pass"
      : tone === "bad"
      ? "text-grade-fail"
      : "text-ink";

  return (
    <div
      className={`card grid overflow-hidden divide-y divide-line sm:grid-cols-2 md:divide-y-0 ${
        items.length >= 4 ? "md:grid-cols-4" : "md:grid-cols-3"
      } ${className}`}
    >
      {items.map((it, i) => (
        <div
          key={it.label}
          className={`px-4 py-3.5 ${i > 0 ? "md:border-l md:border-line" : ""} ${
            i % 2 === 1 ? "sm:border-l sm:border-line" : ""
          }`}
        >
          <div className="text-[10.5px] font-semibold tracking-[0.04em] text-sub">{it.label}</div>
          <div className={`num mt-2 flex items-baseline gap-1 text-[30px] leading-none ${toneClass(it.tone)}`}>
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
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="display text-[15.5px] leading-tight text-ink">{title}</h2>
        {desc && <p className="mt-1 text-[11.5px] leading-relaxed text-sub">{desc}</p>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-[7px] border border-line bg-canvas text-[15px] text-slate-400">
        —
      </div>
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      {desc && <p className="mt-1 max-w-sm text-[11.5px] leading-relaxed text-sub">{desc}</p>}
    </div>
  );
}
