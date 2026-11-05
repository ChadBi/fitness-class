import type { AdviceContent, Drill, StudentFacts, Weakness, WeekPlan } from "./types";

/**
 * 静态模板：AI 未配置 / 调用失败 / 输出不合规时使用。
 * 内容按项目组织，结构与 AI 输出完全一致，页面无需区分来源。
 */

interface ItemTemplate {
  diagnosis: string;
  goal: string;
  drills: Drill[];
  keyPoints: string[];
  cautions: string[];
}

const T: Record<string, ItemTemplate> = {
  vitalCapacity: {
    diagnosis: "肺活量偏低，反映心肺耐力与呼吸肌力量不足，长距离跑、爬楼容易气促。",
    goal: "8–12 周内肺活量提升 10%–20%，跑步时呼吸节奏更稳。",
    drills: [
      { name: "有氧慢跑", detail: "能边跑边说话的强度，持续 20–30 分钟", freq: "每周 3 次" },
      { name: "腹式呼吸训练", detail: "吸气 4 秒、屏 2 秒、呼气 6 秒，每次 10 组", freq: "每日 1 次" },
      { name: "吹气球", detail: "一次吹到极限，每组 5 个，做 3 组", freq: "每周 3 次" },
      { name: "游泳或跳绳", detail: "游泳 30 分钟或跳绳 5 组 × 2 分钟", freq: "每周 1–2 次" },
    ],
    keyPoints: ["呼气时间要长于吸气时间，重点练呼气肌", "训练时保持鼻吸口呼，不要憋气发力"],
    cautions: ["雾霾或高湿天气改室内训练", "出现头晕、胸闷立即停止并告知老师"],
  },
  sprint50: {
    diagnosis: "50 米成绩不理想，反映下肢爆发力与起跑反应不足。",
    goal: "8 周内 50 米成绩提升 0.2–0.4 秒。",
    drills: [
      { name: "原地高抬腿", detail: "20 秒 × 4 组，强调频率而非幅度", freq: "每周 3 次" },
      { name: "短距离冲刺", detail: "20–30 米全速跑，6–8 趟，充分间歇", freq: "每周 2 次" },
      { name: "立定跳远 / 蛙跳", detail: "立定跳远 8 次 × 3 组", freq: "每周 2 次" },
      { name: "起跑练习", detail: "蹲踞式起跑 10 次，专注前 3 步蹬地", freq: "每周 2 次" },
    ],
    keyPoints: ["冲刺质量比数量重要，每组之间必须充分休息", "前 10 米用前脚掌着地，身体前倾"],
    cautions: ["充分热身 10 分钟以上，避免腘绳肌拉伤", "跑道湿滑时改为原地爆发力练习"],
  },
  sitAndReach: {
    diagnosis: "坐位体前屈成绩偏低，腘绳肌与下背部柔韧性不足。",
    goal: "6–8 周内成绩提升 3–5 厘米。",
    drills: [
      { name: "静态体前屈", detail: "坐姿前屈保持 30 秒 × 4 组，不弹振", freq: "每日 1 次" },
      { name: "腘绳肌拉伸", detail: "单腿伸直体前屈，每侧 30 秒 × 3 组", freq: "每日 1 次" },
      { name: "猫牛式", detail: "脊柱逐节活动，15 次 × 2 组", freq: "每日 1 次" },
      { name: "瑜伽下犬式", detail: "保持 40 秒 × 3 组", freq: "每周 4 次" },
    ],
    keyPoints: ["拉伸要缓慢到位，有牵拉感但不疼痛", "呼气时加深幅度，不要屏气硬压"],
    cautions: ["腰椎间盘问题者避免大幅前屈", "测试前做 5 分钟动态热身，冷身直接测容易拉伤"],
  },
  standingLongJump: {
    diagnosis: "立定跳远成绩偏低，下肢弹跳力与摆臂协调不足。",
    goal: "8 周内成绩提升 8–15 厘米。",
    drills: [
      { name: "深蹲跳", detail: "12 次 × 3 组，落地缓冲", freq: "每周 3 次" },
      { name: "立定跳远分解", detail: "预摆—蹬伸—收腹—落地，8 次 × 3 组", freq: "每周 3 次" },
      { name: "单腿跳", detail: "每侧 10 次 × 2 组", freq: "每周 2 次" },
      { name: "核心收腹", detail: "仰卧举腿 15 次 × 3 组", freq: "每周 3 次" },
    ],
    keyPoints: ["摆臂与蹬地要同步，落地时屈膝缓冲", "重点练「收腹举腿」，很多人输在腾空阶段"],
    cautions: ["在软垫或草地上练习，避免硬地反复冲击膝踝", "膝踝有旧伤者减量"],
  },
  pullUp: {
    diagnosis: "引体向上次数偏少，背阔肌与上肢拉力不足。",
    goal: "10 周内引体向上提升 3–6 次。",
    drills: [
      { name: "弹力带辅助引体", detail: "6–8 次 × 3 组，逐步减小辅助", freq: "每周 3 次" },
      { name: "离心引体", detail: "跳上去后 5 秒缓慢下放，5 次 × 3 组", freq: "每周 2 次" },
      { name: "悬垂", detail: "静力悬垂 30–60 秒 × 3 组", freq: "每周 3 次" },
      { name: "划船 / 弹力带下拉", detail: "12 次 × 3 组", freq: "每周 2 次" },
    ],
    keyPoints: ["离心阶段（下放）比上拉更能长力量", "肩胛先下沉再屈臂，避免耸肩代偿"],
    cautions: ["手掌起茧及时处理，避免撕裂", "肩关节疼痛立即停止"],
  },
  sitUp60: {
    diagnosis: "1 分钟仰卧起坐次数偏少，腹部耐力与节奏控制不足。",
    goal: "8 周内提升 8–15 次/分钟。",
    drills: [
      { name: "仰卧起坐计时", detail: "30 秒 × 4 组，组间休息 60 秒", freq: "每周 3 次" },
      { name: "卷腹", detail: "20 次 × 3 组，只起肩胛", freq: "每周 3 次" },
      { name: "平板支撑", detail: "40 秒 × 3 组", freq: "每周 3 次" },
      { name: "仰卧举腿", detail: "15 次 × 3 组", freq: "每周 2 次" },
    ],
    keyPoints: ["全程保持匀速节奏，前 40 秒不要冲太快", "双手抱头时不要用力拉扯颈部"],
    cautions: ["腰部不适者改为卷腹，减少屈髋幅度", "测试前避免饱腹"],
  },
  endurance: {
    diagnosis: "耐力跑成绩偏慢，有氧基础与配速控制不足。",
    goal: "10 周内成绩提升 20–40 秒。",
    drills: [
      { name: "轻松跑", detail: "能正常对话的强度，25–35 分钟", freq: "每周 3 次" },
      { name: "间歇跑", detail: "400 米 × 4–6 组，组间慢走 2 分钟", freq: "每周 1 次" },
      { name: "节奏跑", detail: "略吃力的配速持续 10–15 分钟", freq: "每周 1 次" },
      { name: "核心与下肢力量", detail: "深蹲 15 次 × 3 组 + 平板 40 秒 × 3 组", freq: "每周 2 次" },
    ],
    keyPoints: ["前 1/3 路程压住速度，后程才不会崩", "每周总跑量增幅不超过 10%"],
    cautions: ["出现膝关节刺痛立即停止", "高温天气减量并补水"],
  },
  bmiHigh: {
    diagnosis: "BMI 处于超重或肥胖区间，会影响耐力跑与跳跃类项目表现。",
    goal: "12 周内体重下降 3%–5%，同时保持力量水平。",
    drills: [
      { name: "快走 / 慢跑交替", detail: "走 2 分钟 + 跑 3 分钟，循环 5 次", freq: "每周 4 次" },
      { name: "全身循环训练", detail: "深蹲、俯卧撑、开合跳各 12 次为一轮，做 3 轮", freq: "每周 3 次" },
      { name: "饮食记录", detail: "记录每日主食与含糖饮料摄入", freq: "每日" },
      { name: "抗阻训练", detail: "弹力带全身练习 20 分钟", freq: "每周 2 次" },
    ],
    keyPoints: ["减重靠饮食与有氧配合，单靠运动效果有限", "保证蛋白质摄入，避免减重同时掉肌肉"],
    cautions: ["不要节食，青春期与青年期营养不足影响发育", "体重下降速度控制在每周 0.5 公斤以内"],
  },
  bmiLow: {
    diagnosis: "BMI 处于低体重区间，可能影响力量与耐力表现。",
    goal: "12 周内体重合理增加 2–3 公斤，以肌肉为主。",
    drills: [
      { name: "抗阻训练", detail: "深蹲、俯卧撑、划船各 10–12 次 × 3 组", freq: "每周 3 次" },
      { name: "加餐", detail: "正餐外加一次牛奶 + 鸡蛋或坚果", freq: "每日" },
      { name: "复合动作", detail: "硬拉/深蹲类动作，重量渐进", freq: "每周 2 次" },
    ],
    keyPoints: ["增重要靠力量训练 + 足量蛋白，不是单纯多吃", "睡眠不足会显著影响增肌效果"],
    cautions: ["短期体重明显下降应先排查疾病", "避免只做有氧，会进一步消耗"],
  },
};

const ITEM_TO_TEMPLATE: Record<string, keyof typeof T> = {
  vitalCapacity: "vitalCapacity",
  sprint50: "sprint50",
  sitAndReach: "sitAndReach",
  standingLongJump: "standingLongJump",
  pullUp: "pullUp",
  sitUp60: "sitUp60",
  run1000: "endurance",
  run800: "endurance",
};

/** 按薄弱项生成静态建议 */
export function buildTemplateAdvice(facts: StudentFacts): AdviceContent {
  const weaknesses: Weakness[] = [];
  const keyPoints: string[] = [];
  const cautions: string[] = [];
  const drillSets: Drill[][] = [];

  for (const w of facts.weak.slice(0, 3)) {
    const key = ITEM_TO_TEMPLATE[w.code];
    const t = key ? T[key] : undefined;
    if (!t) continue;
    weaknesses.push({
      item: w.code,
      name: w.name,
      diagnosis: `${w.name}当前 ${w.display}，单项得分 ${w.score} 分。${t.diagnosis}`,
      goal: t.goal,
    });
    drillSets.push(t.drills);
    t.keyPoints.forEach((k) => !keyPoints.includes(k) && keyPoints.push(k));
    t.cautions.forEach((c) => !cautions.includes(c) && cautions.push(c));
  }

  // BMI 异常单独补一条
  if (facts.bmi.band && facts.bmi.band !== "正常" && facts.bmi.value != null) {
    const t = facts.bmi.band === "低体重" ? T.bmiLow : T.bmiHigh;
    weaknesses.push({
      item: "bmi",
      name: "体重指数",
      diagnosis: `BMI ${facts.bmi.value.toFixed(1)}，属于「${facts.bmi.band}」。${t.diagnosis}`,
      goal: t.goal,
    });
    drillSets.push(t.drills);
    t.keyPoints.forEach((k) => !keyPoints.includes(k) && keyPoints.push(k));
    t.cautions.forEach((c) => !cautions.includes(c) && cautions.push(c));
  }

  if (weaknesses.length === 0) {
    return {
      summary: `本次总分 ${facts.totalScore?.toFixed(1) ?? "—"} 分（${facts.grade}），各项均衡，没有明显短板。保持现有运动习惯即可。`,
      weaknesses: [],
      plan: [
        {
          week: "维持期",
          focus: "保持全面体能，避免只练擅长项目",
          drills: [
            { name: "有氧运动", detail: "慢跑、游泳、球类任选，30 分钟", freq: "每周 3 次" },
            { name: "力量训练", detail: "深蹲、俯卧撑、核心各 3 组", freq: "每周 2 次" },
            { name: "柔韧练习", detail: "全身静态拉伸 10 分钟", freq: "每日" },
          ],
        },
      ],
      keyPoints: ["保持每周 3 次以上、每次 30 分钟以上的中等强度运动"],
      cautions: ["成绩好也要注意热身与恢复，避免运动损伤"],
      source: "TEMPLATE",
      generatedAt: new Date().toISOString(),
    };
  }

  // 把各项目的训练手段按周排开
  const plan: WeekPlan[] = [];
  const weeks = ["第 1–4 周（基础期）", "第 5–8 周（强化期）", "第 9–12 周（巩固期）"];
  weeks.forEach((week, wi) => {
    const drills: Drill[] = [];
    drillSets.forEach((set) => {
      // 每个阶段取该项目的 1–2 个手段，轮换避免单调
      const pick = set.slice(wi % 2, (wi % 2) + 2);
      pick.forEach((d) => drills.push(d));
    });
    if (drills.length > 0) {
      plan.push({
        week,
        focus: wi === 0 ? "建立规律，动作定型" : wi === 1 ? "提高强度，突破瓶颈" : "稳定成绩，赛前调整",
        drills: drills.slice(0, 6),
      });
    }
  });

  const names = weaknesses.map((w) => w.name).join("、");
  return {
    summary: `本次总分 ${facts.totalScore?.toFixed(1) ?? "—"} 分（${facts.grade}）。主要短板是${names}，下面按 12 周给出训练安排。`,
    weaknesses,
    plan,
    keyPoints: keyPoints.slice(0, 5),
    cautions: [
      ...cautions.slice(0, 4),
      "本建议由系统按薄弱项模板生成，仅供参考，不替代专业指导；如有不适请停止训练并告知老师",
    ],
    source: "TEMPLATE",
    generatedAt: new Date().toISOString(),
  };
}
