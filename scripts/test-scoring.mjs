/**
 * 评分引擎对账测试
 * 期望值全部按国标原表手工计算，不来自引擎自身输出
 * 用法: node scripts/test-scoring.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { scoreStudent, scoreItem, parseRaw } from "../src/lib/scoring/engine.mjs";

const S = JSON.parse(fs.readFileSync(path.resolve("data/standard/university-2014.json"), "utf8"));

let pass = 0, fail = 0;
const eq = (name, actual, expect, tol = 0) => {
  const ok = typeof expect === "number" ? Math.abs(actual - expect) <= tol : actual === expect;
  if (ok) { pass++; console.log(`  ✓ ${name}  → ${actual}`); }
  else { fail++; console.log(`  ✗ ${name}  期望 ${expect}，实际 ${actual}`); }
};

console.log("\n评分引擎对账测试\n");

/* ── A. 原始值解析 ── */
console.log("[A] 原始值解析");
eq("3'42\" → 222 秒", parseRaw("3'42\"", "TIME"), 222);
eq("3'42 → 222 秒（缺引号）", parseRaw("3'42", "TIME"), 222);
eq("3:42 → 222 秒（冒号）", parseRaw("3:42", "TIME"), 222);
eq("222 → 222 秒（直接填秒）", parseRaw("222", "TIME"), 222);
eq("7.8 → 7.8", parseRaw("7.8", "NUM"), 7.8);
eq("空值 → null", parseRaw("", "NUM"), null);

/* ── B. 全项恰好 80 分（男 · 大二）── */
console.log("\n[B] 男生大二，七项全部踩 80 分线 → 标准分应为 83.0");
const B = scoreStudent(S, {
  gender: "M", grade: "大二", heightCm: 175, weightKg: 68,
  items: { vitalCapacity: 4300, sprint50: 7.1, sitAndReach: 17.7, standingLongJump: 248, pullUp: 15, run1000: "3'42\"" },
});
B.breakdown.forEach((b) => console.log(`      ${b.name.padEnd(12)} 权重${String(b.weight).padStart(2)}%  单项 ${b.score}`));
eq("标准分", B.standardScore, 83.0);
eq("附加分", B.bonusScore, 0);
eq("总分", B.totalScore, 83.0);
eq("等级", B.grade, "良好");

/* ── C. 全项恰好 80 分（女 · 大三）── */
console.log("\n[C] 女生大三，七项全部踩 80 分线 → 标准分应为 83.0");
const C = scoreStudent(S, {
  gender: "F", grade: "大三", heightCm: 162, weightKg: 55,
  items: { vitalCapacity: 3050, sprint50: 8.2, sitAndReach: 19.5, standingLongJump: 182, sitUp60: 47, run800: "3'42\"" },
});
C.breakdown.forEach((b) => console.log(`      ${b.name.padEnd(12)} 权重${String(b.weight).padStart(2)}%  单项 ${b.score}`));
eq("标准分", C.standardScore, 83.0);
eq("等级", C.grade, "良好");

/* ── D. 男女项目互斥 ── */
console.log("\n[D] 女生不应出现引体向上 / 1000 米");
eq("女生项目数", C.breakdown.length, 7);
eq("含引体向上", C.breakdown.some((b) => b.code === "pullUp"), false);
eq("含 1000 米", C.breakdown.some((b) => b.code === "run1000"), false);
eq("含仰卧起坐", C.breakdown.some((b) => b.code === "sitUp60"), true);

/* ── E. 阶梯取分（不插值）── */
console.log("\n[E] 阶梯取分：达到哪一档就得那一档的分，档位之间无中间分");
const si = (itemCode, rawValue, gender = "M", grade = "大二") =>
  scoreItem(S, { itemCode, gender, grade, rawValue }).score;

// 肺活量 男大二：4300@80 → 4550@85
eq("肺活量 4299（差 1ml）→ 78", si("vitalCapacity", 4299), 78);
eq("肺活量 4300（刚好）→ 80", si("vitalCapacity", 4300), 80);
eq("肺活量 4450（介于两档之间）→ 仍是 80", si("vitalCapacity", 4450), 80);
eq("肺活量 4549（差 1ml 到 85 档）→ 仍 80", si("vitalCapacity", 4549), 80);
eq("肺活量 4550（刚好 85 档）→ 85", si("vitalCapacity", 4550), 85);
eq("肺活量 5040（满分线）→ 100", si("vitalCapacity", 5040), 100);
eq("肺活量 5100（超满分）→ 100", si("vitalCapacity", 5100), 100);
eq("肺活量 2299（低于 10 分档）→ 0", si("vitalCapacity", 2299), 0);

// 50 米 男大二（低优）：7.0@85 → 7.1@80 → 7.3@78
eq("50 米 6.99 → 85", si("sprint50", 6.99), 85);
eq("50 米 7.00（刚好 85 档）→ 85", si("sprint50", 7.0), 85);
eq("50 米 7.05（介于两档）→ 80", si("sprint50", 7.05), 80);
eq("50 米 7.10（刚好 80 档）→ 80", si("sprint50", 7.1), 80);
eq("50 米 7.15 → 78", si("sprint50", 7.15), 78);
eq("50 米 10.5（慢于 10 分档 10.1）→ 0", si("sprint50", 10.5), 0);

// 1000 米 男大二（低优）：3'42"=222@80 → 3'47"=227@78
eq("1000 米 3'41\"（221 秒）→ 80", si("run1000", "3'41\""), 80);
eq("1000 米 3'44\"（224 秒）→ 78", si("run1000", "3'44\""), 78);
eq("1000 米 3'47\"（刚好 78 档）→ 78", si("run1000", "3'47\""), 78);
eq("1000 米 3'17\"（满分线）→ 100", si("run1000", "3'17\""), 100);

/* ── F. 附加分 ── */
console.log("\n[F] 附加分");
// 引体向上 29 次：满分 19，超出 10 次 → +10
const F1 = scoreStudent(S, {
  gender: "M", grade: "大二", heightCm: 175, weightKg: 68,
  items: { vitalCapacity: 5040, sprint50: 6.7, sitAndReach: 24.9, standingLongJump: 273, pullUp: 29, run1000: "3'02\"" },
});
const pull = F1.breakdown.find((b) => b.code === "pullUp");
eq("引体 29 次单项分", pull.score, 100);
eq("引体 29 次加分", pull.bonus, 10);
// 1000 米 3'02"=182，满分 197，快 15 秒 → 加分表 [12→3, 16→4]，取 3
eq("1000 米快 15 秒加分", F1.breakdown.find((b) => b.code === "run1000").bonus, 3);
eq("附加分合计", F1.bonusScore, 13);
eq("总分 = 100 + 13", F1.totalScore, 113);
eq("等级", F1.grade, "优秀");

// 两项加分都拉满：引体 +10、1000 米 2'42"=162（快 35 秒）→ +10，合计 120
const F1b = scoreStudent(S, {
  gender: "M", grade: "大二", heightCm: 175, weightKg: 68,
  items: { vitalCapacity: 5040, sprint50: 6.7, sitAndReach: 24.9, standingLongJump: 273, pullUp: 29, run1000: "2'42\"" },
});
eq("1000 米快 35 秒加分", F1b.breakdown.find((b) => b.code === "run1000").bonus, 10);
eq("附加分拉满 20", F1b.bonusScore, 20);
eq("总分封顶 120", F1b.totalScore, 120);

// 女生仰卧起坐 69 次：满分 56，超出 13 → +10
const F2 = scoreStudent(S, {
  gender: "F", grade: "大二", heightCm: 162, weightKg: 55,
  items: { vitalCapacity: 3400, sprint50: 7.5, sitAndReach: 25.8, standingLongJump: 207, sitUp60: 69, run800: "3'18\"" },
});
eq("仰卧起坐 69 次加分", F2.breakdown.find((b) => b.code === "sitUp60").bonus, 10);
eq("800 米满分加分", F2.breakdown.find((b) => b.code === "run800").bonus, 0);

/* ── G. BMI 区间 ── */
console.log("\n[G] BMI 区间");
const bmi = (h, w, g) => scoreItem(S, { itemCode: "bmi", gender: g, grade: "大二", heightCm: h, weightKg: w });
eq("175/68 = 22.2 正常", bmi(175, 68, "M").score, 100);
eq("175/54 = 17.6 低体重", bmi(175, 54, "M").score, 80);
eq("175/78 = 25.5 超重", bmi(175, 78, "M").score, 80);
eq("175/90 = 29.4 肥胖", bmi(175, 90, "M").score, 60);

/* ── H. 免测 ── */
console.log("\n[H] 免测");
const H = scoreStudent(S, { gender: "M", grade: "大一", isExempt: true, items: {} });
eq("免测等级", H.grade, "免测");
eq("免测不计总分", H.totalScore, null);

/* ── I. 年级分组映射 ── */
console.log("\n[I] 年级映射（大一/大二 → Y1_Y2，大三/大四 → Y3_Y4）");
// 肺活量 4800：Y1_Y2 满分档 4800@90，Y3_Y4 需 4900 才是 90，4800 只到 85
eq("大一 4800 → 90", si("vitalCapacity", 4800, "M", "大一"), 90);
eq("大二 4800 → 90", si("vitalCapacity", 4800, "M", "大二"), 90);
eq("大三 4800 → 85", si("vitalCapacity", 4800, "M", "大三"), 85);
eq("大四 4800 → 85", si("vitalCapacity", 4800, "M", "大四"), 85);

/* ── 汇总 ── */
console.log("\n" + "=".repeat(52));
console.log(fail === 0 ? `全部通过：${pass} 项\n` : `通过 ${pass}，失败 ${fail}\n`);
process.exit(fail === 0 ? 0 : 1);
