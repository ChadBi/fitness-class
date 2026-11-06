import type { Config } from "tailwindcss";

/**
 * 深空蓝 · 高级科技风
 *
 * 设计上下文见 .impeccable.md。要点：
 * 1. 近黑的藏青底（不是纯黑），层级靠「表面亮度差 + 发丝边框」
 * 2. 主色是克制的电光蓝，不用霓虹青、不用紫蓝渐变
 * 3. 数字仍用得意黑，文字用系统中文字体
 * 4. 2026-11 重构：圆角放大、阴影改为带色调的 CSS 变量（--sh-*），新增 elev / glow 色
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // 全部走 CSS 变量：深/浅两套值在 globals.css 里定义，组件不用改
        canvas: "rgb(var(--c-canvas) / <alpha-value>)",
        elev: "rgb(var(--c-elev) / <alpha-value>)",
        glow: "rgb(var(--c-glow) / <alpha-value>)",
        card: "rgb(var(--c-card) / <alpha-value>)",
        well: "rgb(var(--c-well) / <alpha-value>)",
        line: {
          DEFAULT: "rgb(var(--c-line) / <alpha-value>)",
          strong: "rgb(var(--c-line-strong) / <alpha-value>)",
        },
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        body: "rgb(var(--c-body) / <alpha-value>)",
        sub: "rgb(var(--c-sub) / <alpha-value>)",
        brand: {
          DEFAULT: "rgb(var(--c-brand) / <alpha-value>)",
          soft: "rgb(var(--c-brand-soft) / <alpha-value>)",
          line: "rgb(var(--c-brand-line) / <alpha-value>)",
          dark: "rgb(var(--c-brand-dark) / <alpha-value>)",
        },
        track: {
          DEFAULT: "rgb(var(--c-track) / <alpha-value>)",
          soft: "rgb(var(--c-track-soft) / <alpha-value>)",
          line: "rgb(var(--c-track-line) / <alpha-value>)",
        },
        rail: {
          DEFAULT: "rgb(var(--c-rail) / <alpha-value>)",
          soft: "rgb(var(--c-rail-soft) / <alpha-value>)",
          line: "rgb(var(--c-rail-line) / <alpha-value>)",
          text: "rgb(var(--c-rail-text) / <alpha-value>)",
          dim: "rgb(var(--c-rail-dim) / <alpha-value>)",
        },
        cover: {
          DEFAULT: "rgb(var(--c-cover) / <alpha-value>)",
          ink: "rgb(var(--c-cover-ink) / <alpha-value>)",
          text: "rgb(var(--c-cover-text) / <alpha-value>)",
          dim: "rgb(var(--c-cover-dim) / <alpha-value>)",
          line: "rgb(var(--c-cover-line) / <alpha-value>)",
        },
        grade: {
          excellent: "rgb(var(--c-excellent) / <alpha-value>)",
          good: "rgb(var(--c-good) / <alpha-value>)",
          pass: "rgb(var(--c-pass) / <alpha-value>)",
          fail: "rgb(var(--c-fail) / <alpha-value>)",
        },
        "grade-soft": {
          excellent: "rgb(var(--c-excellent-soft) / <alpha-value>)",
          good: "rgb(var(--c-good-soft) / <alpha-value>)",
          pass: "rgb(var(--c-pass-soft) / <alpha-value>)",
          fail: "rgb(var(--c-fail-soft) / <alpha-value>)",
        },
        "grade-line": {
          excellent: "rgb(var(--c-excellent-line) / <alpha-value>)",
          good: "rgb(var(--c-good-line) / <alpha-value>)",
          pass: "rgb(var(--c-pass-line) / <alpha-value>)",
          fail: "rgb(var(--c-fail-line) / <alpha-value>)",
        },
        slate: {
          50: "rgb(var(--c-s50) / <alpha-value>)",
          100: "rgb(var(--c-s100) / <alpha-value>)",
          200: "rgb(var(--c-s200) / <alpha-value>)",
          300: "rgb(var(--c-s300) / <alpha-value>)",
          400: "rgb(var(--c-s400) / <alpha-value>)",
          500: "rgb(var(--c-s500) / <alpha-value>)",
          600: "rgb(var(--c-s600) / <alpha-value>)",
          700: "rgb(var(--c-s700) / <alpha-value>)",
          800: "rgb(var(--c-s800) / <alpha-value>)",
          900: "rgb(var(--c-s900) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "PingFang SC",
          "Hiragino Sans GB",
          "Microsoft YaHei",
          "sans-serif",
        ],
        display: [
          "Smiley Sans",
          "-apple-system",
          "BlinkMacSystemFont",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
      },
      borderRadius: {
        card: "14px",
        btn: "10px",
      },
      boxShadow: {
        card: "var(--sh-card)",
        lift: "var(--sh-lift)",
        pop: "var(--sh-pop)",
        glow: "var(--sh-glow)",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        spring: "cubic-bezier(0.34, 1.4, 0.5, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
