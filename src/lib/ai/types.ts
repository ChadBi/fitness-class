export interface Drill {
  name: string;
  detail: string;
  freq: string;
}

export interface WeekPlan {
  week: string;
  focus: string;
  drills: Drill[];
}

export interface Weakness {
  item: string;
  name: string;
  diagnosis: string;
  goal: string;
}

export interface AdviceContent {
  summary: string;
  weaknesses: Weakness[];
  plan: WeekPlan[];
  keyPoints: string[];
  cautions: string[];
  source: "AI" | "TEMPLATE";
  generatedAt: string;
  /** 降级原因，随内容一起缓存，命中缓存时也能说明为什么不是 AI */
  fallbackReason?: string;
}

/** 传给模型的「事实」，全部由后端算好，模型只负责组织语言 */
export interface StudentFacts {
  name: string;
  gender: "M" | "F";
  gradeLabel: string;
  batchName: string;
  totalScore: number | null;
  grade: string;
  standardScore: number | null;
  bonusScore: number | null;
  bmi: { value: number | null; band: string; score: number | null };
  items: Array<{
    code: string;
    name: string;
    unit: string;
    raw: number | null;
    display: string;
    score: number | null;
    weight: number;
  }>;
  weak: Array<{ code: string; name: string; score: number; display: string }>;
  history: Array<{ batch: string; total: number | null }>;
}
