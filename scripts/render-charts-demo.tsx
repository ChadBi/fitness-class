/**
 * 图表自检：用假数据把三个组件渲染成独立 HTML，
 * 既能肉眼查看，也能用脚本校验标签有没有越界。
 *
 * 运行：npx tsx scripts/render-charts-demo.tsx
 * 产物：/tmp/charts-demo.html
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { RadarChart, RadarLegend } from "../src/components/charts/radar";
import { LineChart } from "../src/components/charts/line";
import { BarChart } from "../src/components/charts/bar";

const radar = renderToStaticMarkup(
  <RadarChart
    axes={[
      { label: "BMI" },
      { label: "肺活量" },
      { label: "50 米" },
      { label: "体前屈" },
      { label: "立定跳远" },
      { label: "引体/仰卧" },
      { label: "1000/800m" },
    ]}
    series={[
      {
        label: "本人",
        values: [80, 72, 66, 88, 74, 48, 42],
        color: "#4C8DFF",
        primary: true,
      },
      {
        label: "班级均值",
        values: [82, 75, 70, 71, 76, 55, 46],
        color: "#6C7C95",
        dashed: true,
      },
    ]}
  />
);

const line = renderToStaticMarkup(
  <LineChart
    points={[
      { label: "25 秋", value: 66.4 },
      { label: "26 春", value: 68.3 },
      { label: "26 秋", value: 71.9 },
    ]}
    refs={[
      { value: 80, label: "评优", color: "#0284C7" },
      { value: 60, label: "达标", color: "#D97706" },
    ]}
  />
);

const bar = renderToStaticMarkup(
  <BarChart
    items={[
      { label: "优秀", value: 0, color: "#059669" },
      { label: "良好", value: 5, color: "#0284C7" },
      { label: "及格", value: 26, color: "#D97706" },
      { label: "不及格", value: 9, color: "#DC2626" },
    ]}
    unit="人"
  />
);

const legend = renderToStaticMarkup(<RadarLegend />);

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>图表自检</title>
<style>
  body{margin:0;padding:24px;background:#F8FAFC;font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#0F172A}
  .grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));max-width:1100px}
  .card{background:#fff;border:1px solid #E8EDF3;border-radius:12px;padding:14px 16px 6px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
  h2{font-size:14px;margin:0 0 2px}
  p{font-size:11.5px;color:#6B7280;margin:0 0 6px}
  .full{grid-column:1/-1}
</style></head>
<body><div class="grid">
  <div class="card"><h2>体质画像</h2><p>各项得分，虚线为同性别班级均值</p>${legend}${radar}</div>
  <div class="card"><h2>等级分布</h2><p>柱状图 · 单位人</p>${bar}</div>
  <div class="card full"><h2>历次总分</h2><p>共 3 次体测 · 虚线为达标线 60 / 评优线 80</p>${line}</div>
</div></body></html>`;

const out = join(tmpdir(), "charts-demo.html");
writeFileSync(out, html, "utf-8");
console.log("已生成 " + out);

// ── 几何自检：所有 text 的坐标是否落在 viewBox 内 ──
const checks: Array<[string, string, number, number]> = [
  ["雷达图", radar, 360, 300],
  ["折线图", line, 640, 220],
  ["柱状图", bar, 360, 170],
];

let bad = 0;
for (const [name, svg, w, h] of checks) {
  // 注意用 \s 界定，否则会匹配到 opacity="0.85" 里的 y="
  const texts = [...svg.matchAll(/<text[^>]*?\sx="([\d.-]+)"[^>]*?\sy="([\d.-]+)"/g)];
  const outside = texts.filter((m) => {
    const x = Number(m[1]);
    const y = Number(m[2]);
    // 文字锚点留出余量，粗略判断是否越界
    return x < 0 || x > w || y < 6 || y > h - 2;
  });
  const nan = svg.includes("NaN") || svg.includes("undefined");
  console.log(
    `${name}: ${texts.length} 个文本，越界 ${outside.length} 个，非法值 ${nan ? "有" : "无"}`
  );
  if (outside.length || nan) {
    bad++;
    outside.slice(0, 3).forEach((m) => console.log("   →", m[0].slice(0, 60)));
  }
}
console.log(bad === 0 ? "\n几何自检通过" : `\n有 ${bad} 个图需要调整`);
