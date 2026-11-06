import Link from "next/link";
import { Compass } from "@phosphor-icons/react/dist/ssr/Compass";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr/ArrowLeft";

/** 细网格纹理：中心可见、四周渐隐，只做背景氛围（与 403 页一致） */
const GRID_STYLE: React.CSSProperties = {
  backgroundImage:
    "linear-gradient(rgb(var(--c-line) / 0.7) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--c-line) / 0.7) 1px, transparent 1px)",
  backgroundSize: "44px 44px",
  backgroundPosition: "center center",
  maskImage: "radial-gradient(ellipse 58% 52% at 50% 44%, #000 25%, transparent 78%)",
  WebkitMaskImage: "radial-gradient(ellipse 58% 52% at 50% 44%, #000 25%, transparent 78%)",
};

const GLOW_STYLE: React.CSSProperties = {
  background: "radial-gradient(closest-side, rgb(var(--c-glow) / 0.2), transparent)",
};

/** 404：根路径会按登录状态与角色自动分流，所以直接回 / 即可 */
export default function NotFound() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 print:hidden" style={GRID_STYLE} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[42%] h-[440px] w-[640px] max-w-[140vw] -translate-x-1/2 -translate-y-1/2 print:hidden"
        style={GLOW_STYLE}
      />

      <div className="reveal relative w-full max-w-[440px] text-center">
        <span className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-btn border border-brand-line bg-brand-soft text-brand shadow-card">
          <Compass size={18} weight="bold" aria-hidden="true" />
        </span>

        <p
          aria-hidden="true"
          className="display-brand select-none bg-gradient-to-b from-ink via-ink/80 to-ink/20 bg-clip-text text-[124px] leading-[0.9] text-transparent drop-shadow-[0_12px_40px_rgb(var(--c-glow)/0.3)] sm:text-[152px]"
        >
          404
        </p>
        <div aria-hidden="true" className="mx-auto mb-6 mt-4 h-px w-28 bg-gradient-to-r from-transparent via-brand/70 to-transparent" />

        <h1 className="display text-[20px] text-ink">页面不存在</h1>
        <p className="mx-auto mt-2.5 max-w-[340px] text-[12.5px] leading-relaxed text-sub">
          这个地址没有对应的页面，可能是链接写错了，或页面已被移除。
        </p>
        <Link href="/" className="btn-primary mt-7 inline-flex px-5">
          <ArrowLeft size={14} weight="bold" aria-hidden="true" />
          返回我的首页
        </Link>
      </div>
    </main>
  );
}
