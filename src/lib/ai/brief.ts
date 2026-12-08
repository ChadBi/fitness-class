import { prisma } from "@/lib/db";
import { PROMPT_REVISION } from "./revision";
import { getClassInsight, HONOR_LINE } from "@/lib/insight";
import { GRADE_LABEL } from "@/lib/standard";
import { aiConfig, chatJSONWithModel, AiError } from "./client";
import type { Grade } from "@prisma/client";

export interface ClassBriefContent {
  headline: string;
  body: string;
  highlights: string[];
  actions: string[];
  source: "AI" | "TEMPLATE";
  generatedAt: string;
  /**
   * 降级原因。跟着内容一起存进缓存，
   * 否则命中缓存时用户只看到「系统简报」，不知道为什么没走 AI。
   */
  fallbackReason?: string;
}

export interface ClassFacts {
  className: string;
  gradeLabel: string;
  batchName: string;
  schoolYear: string;
  total: number;
  tested: number;
  exempt: number;
  avg: number | null;
  passRate: number | null;
  excellentRate: number | null;
  honorRate: number | null;
  dist: Record<"优秀" | "良好" | "及格" | "不及格", number>;
  weak: Array<{ name: string; gender: string; avgScore: number; failCount: number }>;
  focusCount: number;
  focusTop: string[];
  prev: { name: string; avg: number | null } | null;
  delta: { improved: number; declined: number; same: number } | null;
  maleCount: number;
  femaleCount: number;
  maleAvg: number | null;
  femaleAvg: number | null;
}

/** 汇总简报需要的班级事实（全部由后端算好） */
export async function buildClassFacts(
  classId: string,
  batchId: string
): Promise<ClassFacts | null> {
  const cls = await prisma.classGroup.findUnique({
    where: { id: classId },
    select: { name: true, schoolYear: true },
  });
  if (!cls) return null;

  const ins = await getClassInsight(classId, batchId);

  const students = await prisma.student.findMany({
    where: { classId, status: "ACTIVE" },
    select: { id: true, gender: true, grade: true },
  });
  const maleIds = new Set(students.filter((s) => s.gender === "M").map((s) => s.id));

  const results = await prisma.batchResult.findMany({
    where: { batchId, grade: { not: "免测" }, totalScore: { not: null } },
    select: { studentId: true, totalScore: true },
  });
  const male = results.filter((r) => maleIds.has(r.studentId));
  const female = results.filter((r) => !maleIds.has(r.studentId));
  const avgOf = (arr: typeof results) =>
    arr.length ? arr.reduce((a, r) => a + (r.totalScore ?? 0), 0) / arr.length : null;

  // 重点关注原因聚合
  const reasonCount = new Map<string, number>();
  for (const f of ins.focus) {
    for (const issue of f.issues) {
      const key = issue.includes("总分")
        ? "总分不及格"
        : issue.includes("单项不及格")
        ? "存在单项不及格"
        : issue.includes("BMI")
        ? "BMI 异常"
        : issue;
      reasonCount.set(key, (reasonCount.get(key) ?? 0) + 1);
    }
  }
  const focusTop = [...reasonCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${k} ${v} 人`);

  const grade = students[0]?.grade as Grade | undefined;

  return {
    className: cls.name,
    gradeLabel: grade ? GRADE_LABEL[grade] : "—",
    batchName: (await prisma.batch.findUnique({ where: { id: batchId }, select: { name: true } }))?.name ?? "",
    schoolYear: cls.schoolYear,
    total: ins.totalStudents,
    tested: ins.tested,
    exempt: ins.exempt,
    avg: ins.avg,
    passRate: ins.passRate,
    excellentRate: ins.excellentRate,
    honorRate: ins.honorRate,
    dist: ins.distribution,
    weak: ins.weakItems.map((w) => ({
      name: w.name,
      gender: w.gender === "M" ? "男生" : "女生",
      avgScore: w.avgScore,
      failCount: w.failCount,
    })),
    focusCount: ins.focus.length,
    focusTop,
    prev: ins.prev ? { name: ins.prev.name, avg: ins.prev.avg } : null,
    delta: ins.delta,
    maleCount: male.length,
    femaleCount: female.length,
    maleAvg: avgOf(male),
    femaleAvg: avgOf(female),
  };
}

export const BRIEF_SYSTEM = `你是高校体育教研室的教学秘书，负责根据体测统计数据撰写班级体质分析简报。

硬性规则：
1. 只使用给定的数据，不得编造任何数字、项目或结论。
2. 不要自行计算或改动分数；所有数字都已在输入中给出。
3. 语气客观、书面化，面向教研组，不使用口语和夸张表达。
4. body 控制在 200–300 字，可被直接引用进工作总结。
5. 你的输出会被程序直接 JSON.parse，因此必须是纯 JSON：不能有 markdown 标题、表格、分点编号或任何说明文字。

JSON 结构：
{
  "headline": "一句话结论，25 字以内",
  "body": "200-300 字的班级体质分析正文",
  "highlights": ["值得肯定的点，2-3 条，每条 30 字以内"],
  "actions": ["下一步教学建议，2-3 条，每条 30 字以内，要具体可执行"]
}`;

export function buildBriefPrompt(f: ClassFacts): string {
  const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const weakLines =
    f.weak.length > 0
      ? f.weak.map((w, i) => `${i + 1}. ${w.name}（${w.gender}）均分 ${w.avgScore.toFixed(1)}，不及格 ${w.failCount} 人`).join("\n")
      : "无明显薄弱项";

  return `班级：${f.className}（${f.gradeLabel}，${f.schoolYear} 学年）
批次：${f.batchName}

人数：应测 ${f.total} 人，实测 ${f.tested} 人，免测 ${f.exempt} 人
男生 ${f.maleCount} 人，均分 ${f.maleAvg?.toFixed(1) ?? "—"}；女生 ${f.femaleCount} 人，均分 ${f.femaleAvg?.toFixed(1) ?? "—"}

成绩概况
班级均分：${f.avg?.toFixed(1) ?? "—"} 分
达标率：${pct(f.passRate)}
优秀率：${pct(f.excellentRate)}
达评优线（${HONOR_LINE} 分）：${pct(f.honorRate)}

等级分布
优秀 ${f.dist["优秀"]} 人 · 良好 ${f.dist["良好"]} 人 · 及格 ${f.dist["及格"]} 人 · 不及格 ${f.dist["不及格"]} 人

薄弱项（按单项均分升序）
${weakLines}

重点关注：${f.focusCount} 人${f.focusTop.length ? `（${f.focusTop.join("；")}）` : ""}

与上一批次对比：${
    f.prev && f.delta
      ? `上一批次「${f.prev.name}」均分 ${f.prev.avg?.toFixed(1) ?? "—"}，本次进步 ${f.delta.improved} 人、退步 ${f.delta.declined} 人、持平 ${f.delta.same} 人`
      : "无历史批次可比"
  }

请撰写本批次班级体质分析简报。

【输出格式 · 必须严格遵守】
只输出一个 JSON 对象，第一个字符必须是 {，最后一个字符必须是 }。
禁止输出标题（如「一、测试基本情况」）、禁止表格、禁止分点编号、禁止任何解释性文字。
body 字段内部用连续的中文句子叙述，不要换行、不要用 markdown。
格式：{"headline":"一句话结论","body":"200-300字正文","highlights":["..."],"actions":["..."]}`;
}

/** 无 AI 时的确定性简报 */
export function buildTemplateBrief(f: ClassFacts): ClassBriefContent {
  const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  const weak = f.weak[0];
  const parts: string[] = [];

  parts.push(
    `${f.className}本批次应测 ${f.total} 人，实测 ${f.tested} 人，班级均分 ${f.avg?.toFixed(1) ?? "—"} 分，达标率 ${pct(f.passRate)}，优秀率 ${pct(f.excellentRate)}。`
  );
  parts.push(
    `等级分布为优秀 ${f.dist["优秀"]} 人、良好 ${f.dist["良好"]} 人、及格 ${f.dist["及格"]} 人、不及格 ${f.dist["不及格"]} 人。`
  );
  if (weak) {
    parts.push(
      `从单项看，${weak.name}（${weak.gender}）平均得分 ${weak.avgScore.toFixed(1)} 分、不及格 ${weak.failCount} 人，是当前最薄弱的环节。`
    );
  }
  if (f.focusCount > 0) {
    parts.push(
      `需重点关注的学生 ${f.focusCount} 人${f.focusTop.length ? `，主要为${f.focusTop.join("、")}` : ""}。`
    );
  }
  if (f.prev && f.delta) {
    parts.push(
      `与「${f.prev.name}」相比，进步 ${f.delta.improved} 人、退步 ${f.delta.declined} 人。`
    );
  }

  const actions: string[] = [];
  if (weak) actions.push(`下阶段把${weak.name}列为教学重点，安排专项练习`);
  if (f.focusCount > 0) actions.push(`对 ${f.focusCount} 名重点关注学生建立跟踪名单，每月复测一次`);
  if (f.honorRate != null && f.honorRate < 0.5) {
    actions.push(`距评优线不足的学生较多，可在课上增加补差训练`);
  }
  if (actions.length === 0) actions.push("保持现有教学安排，关注个体差异");

  return {
    headline: `均分 ${f.avg?.toFixed(1) ?? "—"} 分，达标率 ${pct(f.passRate)}`,
    body: parts.join(""),
    highlights: [
      `优秀 ${f.dist["优秀"]} 人，占实测人数 ${f.tested ? ((f.dist["优秀"] / f.tested) * 100).toFixed(0) : 0}%`,
      f.maleAvg != null && f.femaleAvg != null
        ? `男女均分分别为 ${f.maleAvg.toFixed(1)} 与 ${f.femaleAvg.toFixed(1)}`
        : "已完成全部项目测试",
    ],
    actions,
    source: "TEMPLATE",
    generatedAt: new Date().toISOString(),
  };
}

function validate(raw: unknown): ClassBriefContent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const headline = String(o.headline ?? "").trim();
  const body = String(o.body ?? "").trim();
  if (!headline || body.length < 60) return null;

  const arr = (v: unknown, max: number) =>
    Array.isArray(v)
      ? (v as unknown[]).map((x) => String(x).trim()).filter(Boolean).slice(0, max)
      : [];

  return {
    headline: headline.slice(0, 60),
    body: body.slice(0, 800),
    highlights: arr(o.highlights, 3),
    actions: arr(o.actions, 3),
    source: "AI",
    generatedAt: new Date().toISOString(),
  };
}

/** 读取已有简报（不触发生成） */
export async function findClassBrief(batchId: string) {
  const row = await prisma.aiArtifact.findFirst({
    where: { type: "BRIEF", batchId, studentId: null, revision: PROMPT_REVISION },
    orderBy: { createdAt: "desc" },
  });
  return row ? (row.content as unknown as ClassBriefContent) : null;
}

/** 生成并保存班级简报 */
export async function generateClassBrief(
  classId: string,
  batchId: string
): Promise<{ content: ClassBriefContent; fallbackReason?: string } | null> {
  const facts = await buildClassFacts(classId, batchId);
  if (!facts) return null;

  const cfg = aiConfig();
  let content: ClassBriefContent;
  let usedModel = cfg.model;
  let fallbackReason: string | undefined;

  if (!cfg.enabled) {
    content = buildTemplateBrief(facts);
    fallbackReason = "未配置 DEEPSEEK_API_KEY，当前为系统模板";
  } else {
    try {
      const res = await chatJSONWithModel<unknown>({
        system: BRIEF_SYSTEM,
        user: buildBriefPrompt(facts),
      });
      usedModel = res.model;
      const valid = validate(res.data);
      if (valid) {
        content = valid;
      } else {
        content = buildTemplateBrief(facts);
        fallbackReason = "模型输出未通过校验，已回退系统模板";
      }
    } catch (e) {
      const kind = e instanceof AiError ? e.kind : "unknown";
      const msg = e instanceof Error ? e.message : "未知错误";
      // 降级不能静默：没有这行日志，线上出问题只能靠猜
      console.error(`[ai] 班级简报生成失败 kind=${kind}：${msg}`);
      content = buildTemplateBrief(facts);
      fallbackReason = `AI 调用失败：${msg}，已回退系统模板`;
    }
  }

  // 把原因随内容一起带给展示层
  if (fallbackReason) content = { ...content, fallbackReason };

  const data = {
    type: "BRIEF",
    batchId,
    studentId: null,
    prompt: buildBriefPrompt(facts),
    content: content as never,
    model: content.source === "AI" ? usedModel : "template",
    revision: PROMPT_REVISION,
  };

  // studentId 为 null 时 PG 唯一约束无法拦截重复行，事务内先清理再写入确保最多一条；
  // 且当库里已有 AI 简报时，瞬时故障产生的模板不覆盖既有 AI 简报。
  await prisma.$transaction(async (tx) => {
    const existing = await tx.aiArtifact.findMany({
      where: { type: "BRIEF", batchId, studentId: null, revision: PROMPT_REVISION },
      select: { id: true, model: true },
    });
    if (content.source === "TEMPLATE" && existing.some((r) => r.model !== "template")) {
      return;
    }
    await tx.aiArtifact.deleteMany({
      where: { type: "BRIEF", batchId, studentId: null, revision: PROMPT_REVISION },
    });
    await tx.aiArtifact.create({ data });
  });

  return { content, fallbackReason };
}
