/**
 * 国标评分引擎（纯函数，无副作用，不依赖任何框架）
 *
 * 设计原则：
 * 1. 所有阈值来自 data/standard/university-2014.json，代码里不出现任何魔数
 * 2. 高优/低优由 standard.items[code].direction 声明，不写 if (item === 'sprint50')
 * 3. 男女项目不同 → 学生只持有自己的项目集合，权重自然合计 100，不需要归一化
 * 4. 确定性：同样输入必然同样输出，可单元测试
 *
 * 取分方式：阶梯（step），不插值。
 *   达到某一档的临界值，即得该档分数；档位之间不存在中间分。
 *   高优指标：成绩 ≥ 该档临界值即达标；低优指标：成绩 ≤ 该档临界值即达标。
 *   从满分档向下找第一个达标档，即为最终得分。
 */

/** 解析原始成绩为数值。'3\'42"' -> 222；'7.8' -> 7.8 */
export function parseRaw(value, type) {
  if (value === null || value === undefined || value === "") return null;
  const s = String(value).trim();
  if (type === "TIME") {
    const m = s.match(/^(\d+)\s*[':：]\s*(\d{1,2})(?:\s*["”]?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const n = Number(s);            // 允许直接填秒数
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** BMI 区间判定 */
export function scoreBMI(standard, gender, heightCm, weightKg) {
  if (!heightCm || !weightKg) return null;
  const bmi = weightKg / Math.pow(heightCm / 100, 2);
  const rows = standard.bmi[gender];
  for (const r of rows) {
    const aboveMin = r.min === undefined || bmi >= r.min;
    const belowMax = r.max === undefined || bmi <= r.max;
    if (aboveMin && belowMax) {
      return { bmi: Number(bmi.toFixed(2)), score: r.score, label: r.label };
    }
  }
  return { bmi: Number(bmi.toFixed(2)), score: 0, label: "未知" };
}

/**
 * 单项评分（阶梯取分）
 * @returns {{score:number, raw:number|null, band:string}|null}
 */
export function scoreItem(standard, { itemCode, gender, grade, rawValue, heightCm, weightKg }) {
  const meta = standard.items[itemCode];
  if (!meta) throw new Error(`unknown item: ${itemCode}`);

  // BMI 特例：区间制
  if (meta.type === "BMI") {
    const r = scoreBMI(standard, gender, heightCm, weightKg);
    if (!r) return null;
    return { score: r.score, raw: r.bmi, band: r.label };
  }

  const gradeGroup = standard.gradeMap[grade];
  if (!gradeGroup) throw new Error(`unknown grade: ${grade}`);
  const series = standard.thresholds[itemCode]?.[gender]?.[gradeGroup];
  if (!series) return null;                       // 该性别没有这个项目

  const v = parseRaw(rawValue, meta.type);
  if (v === null) return null;

  const scores = standard.levels;                 // [100,95,...,10]，降序
  const t = series;                               // 与 scores 同序

  // 从满分档开始向下找第一个达标档
  if (meta.direction === "HIGH") {
    for (let i = 0; i < scores.length; i++) {
      if (v >= t[i]) {
        return { score: scores[i], raw: v, band: i === 0 ? "满分" : "" };
      }
    }
  } else {
    for (let i = 0; i < scores.length; i++) {
      if (v <= t[i]) {
        return { score: scores[i], raw: v, band: i === 0 ? "满分" : "" };
      }
    }
  }
  return { score: 0, raw: v, band: "未达标" };
}

/** 附加分：单项封顶 cap（国标为 10），总分上限另由 maxTotal 控制 */
export function scoreBonus(standard, { itemCode, gender, grade, rawValue }) {
  const b = standard.bonus[itemCode];
  if (!b || b.gender !== gender) return 0;
  const meta = standard.items[itemCode];
  const gradeGroup = standard.gradeMap[grade];
  const series = standard.thresholds[itemCode]?.[gender]?.[gradeGroup];
  if (!series) return 0;

  const v = parseRaw(rawValue, meta.type);
  if (v === null) return 0;

  const full = series[0];                         // 100 分对应的成绩
  const delta = b.rule === "EXCEED_COUNT" ? v - full : full - v;
  if (delta <= 0) return 0;

  let bonus = 0;
  for (const [need, pts] of b.table) {
    if (delta >= need) bonus = Math.max(bonus, pts);
  }
  return Math.min(bonus, b.cap);
}

/** 等级判定（按 标准分 + 附加分 的合计） */
export function gradeOf(standard, total) {
  for (const band of standard.gradeBands) {
    if (total >= band.min) return band.grade;
  }
  return "不及格";
}

/**
 * 整人评分
 * @param items { [itemCode]: rawValue }
 */
export function scoreStudent(standard, { gender, grade, heightCm, weightKg, items, isExempt = false }) {
  if (isExempt) return { isExempt: true, standardScore: null, bonusScore: null, totalScore: null, grade: "免测", breakdown: [] };

  const breakdown = [];
  let standardScore = 0;
  let bonusScore = 0;

  for (const [code, meta] of Object.entries(standard.items)) {
    if (meta.gender !== "ALL" && meta.gender !== gender) continue;   // 男女项目不同，直接跳过
    const raw = meta.type === "BMI" ? null : items?.[code];
    const r = scoreItem(standard, { itemCode: code, gender, grade, rawValue: raw, heightCm, weightKg });
    if (!r) { breakdown.push({ code, name: meta.name, weight: meta.weight, score: null, weighted: 0, missing: true }); continue; }

    const weighted = (r.score * meta.weight) / 100;
    standardScore += weighted;
    const bonus = scoreBonus(standard, { itemCode: code, gender, grade, rawValue: raw });
    bonusScore += bonus;

    breakdown.push({
      code, name: meta.name, weight: meta.weight,
      raw: r.raw, score: r.score, weighted: Number(weighted.toFixed(2)),
      bonus, band: r.band || undefined,
    });
  }

  const totalScore = Math.min(standardScore + bonusScore, standard.maxTotal);
  return {
    isExempt: false,
    standardScore: Number(standardScore.toFixed(2)),
    bonusScore,
    totalScore: Number(totalScore.toFixed(2)),
    grade: gradeOf(standard, totalScore),
    breakdown,
  };
}
