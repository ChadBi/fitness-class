import { prisma } from "@/lib/db";
import { PROMPT_REVISION } from "./revision";
import { STANDARD, GRADE_LABEL } from "@/lib/standard";
import type { BreakdownRow } from "@/lib/items";
import { aiConfig, chatJSONWithModel, AiError } from "./client";
import { buildTemplateAdvice } from "./templates";
import type { AdviceContent, StudentFacts } from "./types";

/** 采集「事实」：全部由后端算好，模型只负责组织语言 */
export async function buildFacts(studentId: string, batchId: string): Promise<StudentFacts | null> {
  const [student, batch, result] = await Promise.all([
    prisma.student.findUnique({
      where: { id: studentId },
      select: { id: true, name: true, gender: true, grade: true, classId: true },
    }),
    prisma.batch.findUnique({ where: { id: batchId }, select: { name: true, classId: true, testDate: true } }),
    prisma.batchResult.findFirst({ where: { batchId, studentId } }),
  ]);
  if (!student || !batch || !result) return null;

  const rows = (result.itemScores as unknown as BreakdownRow[] | null) ?? [];
  const bmiRow = rows.find((r) => r.code === "bmi");

  const items = rows
    .filter((r) => r.code !== "bmi" && r.score != null)
    .map((r) => {
      const meta = STANDARD.items[r.code];
      const display =
        meta?.type === "TIME" && r.raw != null
          ? `${Math.floor(r.raw / 60)}'${String(Math.round(r.raw % 60)).padStart(2, "0")}"`
          : r.raw != null
          ? String(r.raw)
          : "—";
      return {
        code: r.code,
        name: r.name,
        unit: meta?.unit ?? "",
        raw: r.raw ?? null,
        display,
        score: r.score ?? null,
        weight: r.weight,
      };
    });

  // 薄弱项：得分 < 80 的，按得分升序
  const weak = items
    .filter((i) => i.score != null && i.score < 80)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .map((i) => ({ code: i.code, name: i.name, score: i.score as number, display: i.display }));

  // 历史趋势
  const prevBatches = await prisma.batch.findMany({
    where: { classId: batch.classId, testDate: { lt: batch.testDate }, status: { not: "ARCHIVED" } },
    orderBy: { testDate: "desc" },
    take: 3,
    select: { id: true, name: true },
  });
  const prevResults = prevBatches.length
    ? await prisma.batchResult.findMany({
        where: { studentId, batchId: { in: prevBatches.map((b) => b.id) } },
        select: { batchId: true, totalScore: true },
      })
    : [];
  const history = [
    ...prevBatches
      .map((b) => ({
        batch: b.name,
        total: prevResults.find((r) => r.batchId === b.id)?.totalScore ?? null,
      }))
      .reverse(),
    { batch: batch.name, total: result.totalScore },
  ];

  return {
    name: student.name,
    gender: student.gender,
    gradeLabel: GRADE_LABEL[student.grade],
    batchName: batch.name,
    totalScore: result.totalScore,
    grade: result.grade ?? "",
    standardScore: result.standardScore,
    bonusScore: result.bonusScore,
    bmi: {
      value: bmiRow?.raw ?? null,
      band: bmiRow?.band ?? "",
      score: bmiRow?.score ?? null,
    },
    items,
    weak,
    history,
  };
}

export const SYSTEM_PROMPT = `你是高校体育教师的助理，负责根据学生体测数据给出可执行的训练建议。

硬性规则：
1. 只能针对学生实际参加并已有成绩的项目给建议，不得编造学生没有的项目。
2. 所有分数、等级、BMI 均由系统算好提供给你，你不得自行计算或改动数字。
3. 训练建议必须具体可执行：写清动作、组数/时长、每周频次。
4. 面向在校大学生，强度与场地条件按普通高校体育场馆考虑。
5. 不提供医疗诊断；涉及身体不适时提示就医。
6. 只输出 JSON，不要任何解释文字、不要 markdown 代码块。

JSON 结构：
{
  "summary": "一句话总评，60 字以内",
  "weaknesses": [
    { "item": "项目代码（必须是给定的薄弱项代码之一）", "diagnosis": "问题诊断，40 字以内", "goal": "8-12 周目标，30 字以内" }
  ],
  "plan": [
    { "week": "第 1-4 周", "focus": "本阶段重点", "drills": [ { "name": "动作名", "detail": "组数/时长/要领", "freq": "每周 X 次" } ] }
  ],
  "keyPoints": ["要点，最多 5 条"],
  "cautions": ["注意事项，最多 4 条，必须包含一条就医/停止训练提示"]
}`;

export function buildUserPrompt(facts: StudentFacts): string {
  const itemLines = facts.items
    .map((i) => `- ${i.name}：${i.display}${i.unit && i.unit !== "s" ? i.unit : ""}，单项 ${i.score} 分（权重 ${i.weight}%）`)
    .join("\n");

  const weakLines =
    facts.weak.length > 0
      ? facts.weak.map((w) => `- ${w.name}（代码 ${w.code}）：${w.display}，${w.score} 分`).join("\n")
      : "无（各项均达 80 分以上）";

  const historyLine = facts.history
    .map((h) => `${h.batch}：${h.total != null ? h.total.toFixed(1) : "—"}`)
    .join(" → ");

  return `学生信息
姓名：${facts.name}
性别：${facts.gender === "M" ? "男" : "女"}
年级：${facts.gradeLabel}
本次批次：${facts.batchName}

本次成绩
总分：${facts.totalScore?.toFixed(1) ?? "—"} 分（${facts.grade}）
标准分：${facts.standardScore?.toFixed(1) ?? "—"}，附加分：${facts.bonusScore ?? 0}
BMI：${facts.bmi.value?.toFixed(1) ?? "—"}（${facts.bmi.band || "未知"}）

各项明细
${itemLines}

薄弱项（单项得分 < 80）
${weakLines}

历史总分
${historyLine}

请针对上述薄弱项给出训练建议。weaknesses 里的 item 只能取以下代码：${facts.weak.map((w) => w.code).join(", ") || "无"}。若没有薄弱项，weaknesses 返回空数组，plan 给一份维持性方案。

【输出格式 · 必须严格遵守】
只输出一个 JSON 对象，第一个字符必须是 {，最后一个字符必须是 }。
禁止输出标题、表格、分点编号、粗体标记（**）或任何解释性文字。
所有文字字段内部用连续的中文句子叙述，不要换行、不要用 markdown。
格式：{"summary":"...","weaknesses":[{"item":"代码","diagnosis":"...","goal":"..."}],"plan":[{"week":"第 1-4 周","focus":"...","drills":[{"name":"...","detail":"...","freq":"..."}]}],"keyPoints":["..."],"cautions":["..."]}`;
}

/** 校验模型输出：结构完整 + 项目代码合法 + 不编造项目 */
function validate(raw: unknown, facts: StudentFacts): AdviceContent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  const allowed = new Set(facts.weak.map((w) => w.code));
  const weaknesses = Array.isArray(o.weaknesses)
    ? (o.weaknesses as Array<Record<string, unknown>>)
        .filter((w) => typeof w?.item === "string" && allowed.has(w.item as string))
        .map((w) => {
          const code = w.item as string;
          const meta = facts.weak.find((x) => x.code === code);
          return {
            item: code,
            name: meta?.name ?? String(w.name ?? code),
            diagnosis: String(w.diagnosis ?? "").slice(0, 200),
            goal: String(w.goal ?? "").slice(0, 120),
          };
        })
        .filter((w) => w.diagnosis.length > 0)
    : [];

  // 有薄弱项但一条都没通过校验 → 视为模型编造，直接降级
  if (facts.weak.length > 0 && weaknesses.length === 0) return null;

  const plan = Array.isArray(o.plan)
    ? (o.plan as Array<Record<string, unknown>>)
        .map((p) => ({
          week: String(p?.week ?? "").slice(0, 40),
          focus: String(p?.focus ?? "").slice(0, 80),
          drills: Array.isArray(p?.drills)
            ? (p.drills as Array<Record<string, unknown>>)
                .map((d) => ({
                  name: String(d?.name ?? "").slice(0, 40),
                  detail: String(d?.detail ?? "").slice(0, 120),
                  freq: String(d?.freq ?? "").slice(0, 30),
                }))
                .filter((d) => d.name.length > 0)
                .slice(0, 6)
            : [],
        }))
        .filter((p) => p.drills.length > 0)
        .slice(0, 4)
    : [];

  if (plan.length === 0) return null;

  const summary = String(o.summary ?? "").slice(0, 200);
  if (!summary) return null;

  return {
    summary,
    weaknesses,
    plan,
    keyPoints: Array.isArray(o.keyPoints)
      ? (o.keyPoints as unknown[]).map((x) => String(x).slice(0, 120)).filter(Boolean).slice(0, 5)
      : [],
    cautions: Array.isArray(o.cautions)
      ? (o.cautions as unknown[]).map((x) => String(x).slice(0, 160)).filter(Boolean).slice(0, 4)
      : [],
    source: "AI",
    generatedAt: new Date().toISOString(),
  };
}

export interface AdviceResult {
  content: AdviceContent;
  fromCache: boolean;
  fallbackReason?: string;
}

/**
 * 生成（或读取缓存）训练建议。
 * 顺序：缓存 → AI → 校验 → 静态模板兜底。任何一步失败都不会让页面报错。
 */
export async function getOrCreateAdvice(
  studentId: string,
  batchId: string,
  opts: { force?: boolean } = {}
): Promise<AdviceResult | null> {
  const facts = await buildFacts(studentId, batchId);
  if (!facts) return null;

  if (!opts.force) {
    const cached = await prisma.aiArtifact.findFirst({
      where: { type: "ADVICE", studentId, batchId, revision: PROMPT_REVISION },
      orderBy: { createdAt: "desc" },
    });
    if (cached) {
      const c = cached.content as unknown as AdviceContent;
      // 命中缓存时把存下来的降级原因也带出去，否则用户只看到「内置模板」不知道为什么
      return { content: c, fromCache: true, fallbackReason: c.fallbackReason };
    }
  }

  const cfg = aiConfig();
  let content: AdviceContent;
  let usedModel = cfg.model;
  let fallbackReason: string | undefined;

  if (!cfg.enabled) {
    content = buildTemplateAdvice(facts);
    fallbackReason = "未配置 DEEPSEEK_API_KEY，当前为内置模板";
  } else {
    try {
      const res = await chatJSONWithModel<unknown>({
        system: SYSTEM_PROMPT,
        user: buildUserPrompt(facts),
      });
      usedModel = res.model;
      const valid = validate(res.data, facts);
      if (!valid) {
        content = buildTemplateAdvice(facts);
        fallbackReason = "模型输出未通过校验（可能编造了不存在的项目），已回退模板";
      } else {
        content = valid;
      }
    } catch (e) {
      const kind = e instanceof AiError ? e.kind : "unknown";
      const msg = e instanceof Error ? e.message : "未知错误";
      // 降级不能静默：没有这行日志，线上出问题只能靠猜
      console.error(`[ai] 训练建议生成失败 kind=${kind}：${msg}`);
      content = buildTemplateAdvice(facts);
      fallbackReason = `AI 调用失败：${msg}，已回退模板`;
    }
  }

  // 仅当 AI 真正生成成功时才写入永久缓存，避免瞬时故障把降级模板锁死
  if (content.source === "AI") {
    const promptText = buildUserPrompt(facts);
    await prisma.aiArtifact.upsert({
      where: {
        type_studentId_batchId_revision: {
          type: "ADVICE",
          studentId,
          batchId,
          revision: PROMPT_REVISION,
        },
      },
      create: {
        type: "ADVICE",
        studentId,
        batchId,
        prompt: promptText,
        content: content as never,
        model: usedModel,
        revision: PROMPT_REVISION,
      },
      update: {
        prompt: promptText,
        content: content as never,
        model: usedModel,
        createdAt: new Date(),
      },
    });
  }

  return { content, fromCache: false, fallbackReason };
}
