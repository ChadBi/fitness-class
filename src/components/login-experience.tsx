"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { Moon } from "@phosphor-icons/react/dist/csr/Moon";
import { Sun } from "@phosphor-icons/react/dist/csr/Sun";
import { LoginParticles } from "@/components/login-particles";

const METRICS = [
  { value: 7, label: "项国标评分" },
  { value: 3, label: "类使用角色" },
  { value: 1, label: "次录入出分" },
];
const TITLE = ["科学体测，", "看见每一次进步"];

export function LoginExperience({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const [light, setLight] = useState(true);

  useEffect(() => {
    // 客户端跳转进 /login、或浏览器禁用存储时，也要落到登录页默认的浅色
    let theme: string | null = null;
    try { theme = localStorage.getItem("theme"); } catch { /* use the login default */ }
    const next = theme !== "dark";
    document.documentElement.classList.toggle("light", next);
    setLight(next);
    try { localStorage.setItem("theme", next ? "light" : "dark"); } catch { /* optional persistence */ }
    const el = root.current;
    if (!el) return;
    if (!el.dataset.ambientPaused) el.dataset.ambientPaused = "false";

    // 面板聚光边框跟随鼠标：只写 CSS 变量，不触发 React 渲染
    const panel = el.querySelector<HTMLElement>(".login-panel");
    const onPanelMove = (e: PointerEvent) => {
      if (!panel) return;
      const r = panel.getBoundingClientRect();
      panel.style.setProperty("--mx", `${e.clientX - r.left}px`);
      panel.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    panel?.addEventListener("pointermove", onPanelMove);

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        const tl = gsap.timeline({ defaults: { ease: "expo.out" } });
        tl.from(".login-header", { y: -18, opacity: 0, duration: 0.9 }, 0.15)
          .from(".login-eyebrow", { y: 14, opacity: 0, duration: 0.8 }, 0.45)
          .from(".login-title-char", {
            yPercent: 110, opacity: 0, rotate: 6, filter: "blur(10px)", duration: 1.1, stagger: 0.045,
          }, 0.55)
          .from(".login-lede > *", { y: 16, opacity: 0, duration: 0.9, stagger: 0.08 }, 1.0)
          .from(".login-metric", { y: 20, opacity: 0, duration: 0.9, stagger: 0.09 }, 1.15)
          .from(".login-panel", { y: 30, scale: 0.965, opacity: 0, duration: 1.3 }, 0.7)
          .from(".login-panel [data-login-enter]", { y: 14, opacity: 0, duration: 0.8, stagger: 0.06 }, 0.95)
          .from(".login-footer", { opacity: 0, duration: 1 }, 1.4);
        tl.eventCallback("onComplete", () => {
          gsap.set([".login-title-char", ".login-lede > *", ".login-metric", ".login-panel", ".login-panel [data-login-enter]"], { clearProps: "all" });
        });

        // 指标数字从 0 滚到目标值
        el.querySelectorAll<HTMLElement>("[data-count]").forEach((node) => {
          const target = Number(node.dataset.count);
          const counter = { v: 0 };
          gsap.to(counter, {
            v: target, duration: 1.6, delay: 1.25, ease: "power3.out",
            onUpdate: () => { node.textContent = String(Math.round(counter.v)); },
          });
        });

        // 登录按钮磁吸
        const submit = el.querySelector<HTMLElement>(".login-submit");
        if (submit) {
          const xTo = gsap.quickTo(submit, "x", { duration: 0.5, ease: "power3.out" });
          const yTo = gsap.quickTo(submit, "y", { duration: 0.5, ease: "power3.out" });
          const onMove = (e: PointerEvent) => {
            if (e.pointerType !== "mouse") return;
            const r = submit.getBoundingClientRect();
            xTo(((e.clientX - r.left) / r.width - 0.5) * 8);
            yTo(((e.clientY - r.top) / r.height - 0.5) * 6);
          };
          const onLeave = () => { xTo(0); yTo(0); };
          submit.addEventListener("pointermove", onMove);
          submit.addEventListener("pointerleave", onLeave);
          return () => {
            submit.removeEventListener("pointermove", onMove);
            submit.removeEventListener("pointerleave", onLeave);
          };
        }
      }, el);
      return () => ctx.revert();
    });
    return () => {
      media.revert();
      panel?.removeEventListener("pointermove", onPanelMove);
    };
  }, []);

  const selectTheme = (next: boolean) => {
    setLight(next);
    document.documentElement.classList.toggle("light", next);
    try { localStorage.setItem("theme", next ? "light" : "dark"); } catch { /* optional persistence */ }
  };

  return (
    <main className="login-page" ref={root}>
      <LoginParticles />

      <header className="login-header">
        <div className="login-brand" aria-label="体测管理，江南大学大学组">
          <span className="login-brand-mark num">体</span>
          <span className="login-brand-copy"><strong>体测管理</strong><span>江南大学 · 大学组</span></span>
        </div>
        <div className="login-theme" role="group" aria-label="外观主题" data-light={light}>
          <span className="login-theme-thumb" aria-hidden="true" />
          <button type="button" aria-label="切换到浅色" aria-pressed={light} onClick={() => selectTheme(true)}><Sun size={17} weight="bold" /></button>
          <button type="button" aria-label="切换到深色" aria-pressed={!light} onClick={() => selectTheme(false)}><Moon size={17} weight="bold" /></button>
        </div>
      </header>

      <div className="login-body">
        <section className="login-hero" aria-labelledby="login-title">
          {/* 粒子人形对齐到这个占位元素：布局由 CSS 决定，引擎只读它的位置 */}
          <div className="login-stage" aria-hidden="true" />
          <div className="login-hero-copy">
            <p className="login-eyebrow"><span className="login-eyebrow-dot" />国家学生体质健康标准 · 大学组</p>
            <h1 id="login-title" className="login-title">
              {TITLE.map((line) => (
                <span key={line} className="login-title-line">
                  {Array.from(line).map((ch, i) => <span key={i} className="login-title-char" style={{ "--i": i } as React.CSSProperties}>{ch}</span>)}
                </span>
              ))}
            </h1>
            <p className="login-lede">
              <span className="login-capabilities">成绩录入 · 国标评分 · 班级分析</span>
              <span>让每一次努力，都有清晰的答案。</span>
            </p>
            <dl className="login-metrics">
              {METRICS.map((metric) => (
                <div key={metric.label} className="login-metric">
                  <dt>{metric.label}</dt>
                  <dd className="num" data-count={metric.value}>{metric.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <section className="login-form-region" aria-label="登录">
          <div className="login-panel">{children}</div>
        </section>
      </div>

      <footer className="login-footer">
        <span>体育部 · 2026</span><span className="login-hint">点击空白处，粒子会重组</span><span>国家学生体质健康标准 · 2014 修订</span>
      </footer>
    </main>
  );
}
