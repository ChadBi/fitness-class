"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { gsap } from "gsap";
import { Moon } from "@phosphor-icons/react/dist/csr/Moon";
import { Sun } from "@phosphor-icons/react/dist/csr/Sun";
import { LoginTrackLights, animateTrackLights } from "@/components/login-track-lights";

const METRICS = [
  { value: "7", label: "项国标评分" },
  { value: "3", label: "类使用角色" },
  { value: "1", label: "次录入出分" },
];

export function LoginExperience({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const [light, setLight] = useState(true);

  useEffect(() => {
    // Also handles client navigation into /login and storage-denied browsers.
    let theme: string | null = null;
    try { theme = localStorage.getItem("theme"); } catch { /* use the login default */ }
    const next = theme !== "dark";
    document.documentElement.classList.toggle("light", next);
    setLight(next);
    try { localStorage.setItem("theme", next ? "light" : "dark"); } catch { /* optional persistence */ }
    const el = root.current;
    if (!el) return;

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from("[data-login-enter]", {
          y: 16, opacity: 0, duration: 0.65, stagger: 0.055, ease: "power2.out", clearProps: "all",
        });
        const ambient = animateTrackLights(el);
        const art = el.querySelector<HTMLElement>(".login-art-parallax");
        const pause = () => {
          const paused = document.hidden;
          ambient.paused(paused);
          el.dataset.ambientPaused = String(paused);
          if (paused && art) gsap.to(art, { x: 0, y: 0, duration: 0.5, overwrite: "auto" });
        };
        const onMove = (event: PointerEvent) => {
          if (document.hidden || event.pointerType !== "mouse" || !art) return;
          const bounds = el.getBoundingClientRect();
          gsap.to(art, {
            x: ((event.clientX - bounds.left) / bounds.width - 0.5) * 12,
            y: ((event.clientY - bounds.top) / bounds.height - 0.5) * 12,
            duration: 1.2, ease: "power2.out", overwrite: "auto",
          });
        };
        const onLeave = () => { if (art) gsap.to(art, { x: 0, y: 0, duration: 1, overwrite: "auto" }); };
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerleave", onLeave);
        document.addEventListener("visibilitychange", pause);
        pause();
        return () => {
          el.removeEventListener("pointermove", onMove);
          el.removeEventListener("pointerleave", onLeave);
          document.removeEventListener("visibilitychange", pause);
          delete el.dataset.ambientPaused;
        };
      }, el);
      return () => ctx.revert();
    });
    return () => media.revert();
  }, []);

  const selectTheme = (next: boolean) => {
    setLight(next);
    document.documentElement.classList.toggle("light", next);
    try { localStorage.setItem("theme", next ? "light" : "dark"); } catch { /* optional persistence */ }
  };

  return (
    <main className="login-page" ref={root}>
      <header className="login-header" data-login-enter>
        <div className="login-brand" aria-label="体测管理，江南大学大学组">
          <span className="login-brand-mark num">体</span>
          <span className="login-brand-copy"><strong>体测管理</strong><span>江南大学 · 大学组</span></span>
        </div>
        <div className="login-theme" role="group" aria-label="外观主题">
          <button type="button" aria-label="切换到浅色" aria-pressed={light} onClick={() => selectTheme(true)}><Sun size={20} /></button>
          <button type="button" aria-label="切换到深色" aria-pressed={!light} onClick={() => selectTheme(false)}><Moon size={20} /></button>
        </div>
      </header>

      <div className="login-body">
        <section className="login-hero" aria-labelledby="login-title">
          <div className="login-art" aria-hidden="true">
            <div className="login-art-parallax">
              <div className="login-track login-track-light" />
              <div className="login-track login-track-dark" />
              <LoginTrackLights />
            </div>
          </div>
          <div className="login-hero-copy">
            <h1 id="login-title" data-login-enter><span>科学体测，</span><span>看见每一次进步</span></h1>
            <p data-login-enter><span className="login-capabilities">成绩录入 · 国标评分 · 班级分析</span><span>让每一次努力，都有清晰的答案。</span></p>
          </div>
          <dl className="login-metrics" data-login-enter>
            {METRICS.map((metric) => <div key={metric.value}><dt>{metric.label}</dt><dd className="num">{metric.value}</dd></div>)}
          </dl>
        </section>
        <section className="login-form-region" aria-label="登录">{children}</section>
      </div>

      <footer className="login-footer" data-login-enter>
        <span>体育部 · 2026</span><span>国家学生体质健康标准 · 2014 修订</span>
      </footer>
    </main>
  );
}
