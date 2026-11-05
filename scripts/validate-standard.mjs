/**
 * 国标数据自检 —— 任何一处不通过都不允许进入开发
 * 用法: node scripts/validate-standard.mjs
 */
import fs from "node:fs";
import path from "node:path";

const FILE = path.resolve("data/standard/university-2014.json");
const S = JSON.parse(fs.readFileSync(FILE, "utf8"));

let pass = 0;
const fails = [];
const ok = (msg) => { pass++; console.log(`  ✓ ${msg}`); };
const bad = (msg) => { fails.push(msg); console.log(`  ✗ ${msg}`); };

const LEVELS = S.levels;
console.log(`\n国标数据自检 · ${S.standard} ${S.version} / ${S.scope}\n`);

/* ── 1. 权重 ── */
console.log("[1] 权重合计");
for (const g of ["M", "F"]) {
  const items = Object.entries(S.items).filter(([, v]) => v.gender === "ALL" || v.gender === g);
  const sum = items.reduce((a, [, v]) => a + v.weight, 0);
  const detail = items.map(([k, v]) => `${k}:${v.weight}`).join(" ");
  sum === 100 ? ok(`${g} 权重合计 100  (${detail})`) : bad(`${g} 权重合计 = ${sum}，应为 100  (${detail})`);
  const n = items.length;
  n === 7 ? ok(`${g} 项目数 7`) : bad(`${g} 项目数 = ${n}，应为 7`);
}

/* ── 2. 每个系列必须 20 档 ── */
console.log("\n[2] 档位数量");
for (const [item, byGender] of Object.entries(S.thresholds)) {
  for (const [g, byGroup] of Object.entries(byGender)) {
    for (const [grp, arr] of Object.entries(byGroup)) {
      arr.length === 20 ? ok(`${item}/${g}/${grp} 20 档`)
                        : bad(`${item}/${g}/${grp} = ${arr.length} 档，应为 20`);
    }
  }
}

/* ── 3. 单调性（核心检查） ── */
console.log("\n[3] 单调性（分数下降时，高优指标必须不升，低优指标必须不降）");
for (const [item, byGender] of Object.entries(S.thresholds)) {
  const dir = S.items[item].direction;
  for (const [g, byGroup] of Object.entries(byGender)) {
    for (const [grp, arr] of Object.entries(byGroup)) {
      let viol = null;
      for (let i = 1; i < arr.length; i++) {
        const prev = arr[i - 1], cur = arr[i];
        if (dir === "HIGH" && cur > prev) viol = `第${i}档 ${prev}→${cur} 上升`;
        if (dir === "LOW" && cur < prev) viol = `第${i}档 ${prev}→${cur} 下降`;
        if (viol) break;
      }
      viol ? bad(`${item}/${g}/${grp} 单调性破坏: ${viol}`)
           : ok(`${item}/${g}/${grp} 单调 (${dir})`);
    }
  }
}

/* ── 4. 男女项目互斥 ── */
console.log("\n[4] 男女项目互斥");
for (const [item, meta] of Object.entries(S.items)) {
  if (meta.gender === "ALL") continue;
  const has = S.thresholds[item] ? Object.keys(S.thresholds[item]) : [];
  has.length === 1 && has[0] === meta.gender
    ? ok(`${item} 仅 ${meta.gender}`)
    : bad(`${item} 性别范围错误: 声明 ${meta.gender}，数据 ${has.join(",") || "空"}`);
}

/* ── 5. 加分表必须单调且封顶 10 ── */
console.log("\n[5] 加分表");
for (const [item, b] of Object.entries(S.bonus)) {
  const t = b.table;
  let mono = true;
  for (let i = 1; i < t.length; i++) {
    if (t[i][0] <= t[i - 1][0] || t[i][1] <= t[i - 1][1]) mono = false;
  }
  const cap = t[t.length - 1][1];
  mono ? ok(`${item} 阈值与加分同向递增`) : bad(`${item} 加分表非单调`);
  cap === b.cap && b.cap === 10 ? ok(`${item} 封顶 ${cap} 分`) : bad(`${item} 封顶 ${cap}，应为 10`);
}

/* ── 6. BMI 区间不重叠且无空洞 ── */
console.log("\n[6] BMI 区间");
for (const [g, rows] of Object.entries(S.bmi)) {
  const normal = rows.find((r) => r.label === "正常");
  const low = rows.find((r) => r.label === "低体重");
  const over = rows.find((r) => r.label === "超重");
  const obese = rows.find((r) => r.label === "肥胖");
  const contiguous =
    Math.abs(low.max - (normal.min - 0.1)) < 1e-9 &&
    Math.abs(normal.max + 0.1 - over.min) < 1e-9 &&
    Math.abs(over.max + 0.1 - obese.min) < 1e-9;
  contiguous ? ok(`${g} 区间连续无缝 (≤${low.max} / ${normal.min}~${normal.max} / ${over.min}~${over.max} / ≥${obese.min})`)
             : bad(`${g} BMI 区间存在空洞或重叠`);
}

/* ── 7. 等级区间覆盖 0~120 ── */
console.log("\n[7] 等级划分");
const bands = S.gradeBands.map((b) => b.min);
const desc = bands.every((v, i) => i === 0 || v < bands[i - 1]);
desc ? ok(`等级分界 ${bands.join(" / ")}`) : bad("等级分界非降序");
S.maxTotal === 120 ? ok("总分上限 120") : bad(`总分上限 ${S.maxTotal}，应为 120`);

/* ── 汇总 ── */
console.log(`\n${"=".repeat(52)}`);
if (fails.length === 0) {
  console.log(`全部通过：${pass} 项检查\n`);
  process.exit(0);
} else {
  console.log(`通过 ${pass} 项，失败 ${fails.length} 项：`);
  fails.forEach((f) => console.log("  - " + f));
  process.exit(1);
}
