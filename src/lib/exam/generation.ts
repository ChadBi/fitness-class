/**
 * 服务端出题任务（v2）。
 *
 * 一次提交创建 GenerationJob：规划好所有批次并落库；前端只轮询「推进一步」，
 * 每步生成一批并**立即写入草稿题库**。因此刷新页面、断网、关闭标签都不会丢题，
 * 跨批次去重靠每步重查题库已有题干，题量不足会自动换片段补题（最多 2 轮）。
 */
import { z } from "zod";
import { AI_MODEL, AiError, chatJSON } from "@/lib/ai/client";
import { prisma } from "@/lib/db";
import {
  allocateByMaterial,
  computeBatchSpecs,
  emptyTypeCounts,
  totalQuestions,
  type BatchSpec,
  type MaterialSource,
  type TypeCounts,
} from "./chunk";
import { buildGenerateSystemPrompt, buildGenerateUserPrompt, PROMPT_REVISION } from "./prompt";
import { dedupeQuestions, normalizeGeneratedQuestions } from "./questions";
import { DIFFICULTIES, QUESTION_TYPES, type Difficulty } from "./types";

const envelopeSchema = z.object({ questions: z.array(z.unknown()) });

export interface GenerationInput {
  typeCounts: TypeCounts;
  difficulty: Difficulty;
  topic?: string;
  customPrompt?: string;
}

interface StoredParams extends GenerationInput {
  materialIds: string[];
  round: number;
  specs: BatchSpec[];
}

export interface JobView {
  id: string;
  status: string;
  created: number;
  total: number;
  doneBatches: number;
  batches: number;
  round: number;
  error: string | null;
}

const busyJobs = new Set<string>();

function view(job: {
  id: string;
  status: string;
  created: number;
  total: number;
  doneBatches: number;
  batches: number;
  round: number;
  error: string | null;
}): JobView {
  return {
    id: job.id,
    status: job.status,
    created: job.created,
    total: job.total,
    doneBatches: job.doneBatches,
    batches: job.batches,
    round: job.round,
    error: job.error,
  };
}

async function loadMaterials(
  teacherId: string,
  ids: string[],
  allOwners = false
): Promise<MaterialSource[]> {
  const rows = await prisma.kbDocument.findMany({
    where: {
      id: { in: ids },
      status: "PARSED",
      ...(allOwners
        ? {}
        : { OR: [{ ownerId: teacherId, scope: "TEACHER_PRIVATE" as const }, { scope: "PUBLIC" as const }] }),
    },
    select: { id: true, fileName: true, textContent: true },
  });
  return rows
    .filter((m) => !!m.textContent)
    .map((m) => ({ id: m.id, fileName: m.fileName, text: m.textContent! }));
}

/** 按缺口缩放题型配额，保证总和正好等于 gap */
function scaleCounts(counts: TypeCounts, gap: number): TypeCounts {
  const total = totalQuestions(counts);
  const out = emptyTypeCounts();
  if (gap <= 0 || total <= 0) return out;
  let left = Math.min(gap, total);
  for (const t of QUESTION_TYPES) {
    const v = Math.min(left, Math.round((counts[t] / total) * left));
    out[t] = v;
    left -= v;
  }
  let i = 0;
  while (left > 0) {
    const t = QUESTION_TYPES[i % QUESTION_TYPES.length]!;
    out[t] = (out[t] ?? 0) + 1;
    left--;
    i++;
  }
  return out;
}

/** 创建任务：读取题库关联资料 → 按份平均分配题数 → 规划批次 */
export async function createGenerationJob(
  bankId: string,
  teacherId: string,
  input: GenerationInput,
  allOwners = false
): Promise<JobView> {
  const links = await prisma.questionBankMaterial.findMany({
    where: {
      bankId,
      ...(allOwners
        ? {}
        : {
            material: {
              OR: [{ ownerId: teacherId, scope: "TEACHER_PRIVATE" as const }, { scope: "PUBLIC" as const }],
            },
          }),
    },
    select: { materialId: true },
    orderBy: { createdAt: "asc" },
  });
  const materialIds = links.map((l) => l.materialId);
  if (materialIds.length === 0) throw new Error("请先在题库里关联至少一份已解析的资料");

  const materials = await loadMaterials(teacherId, materialIds, allOwners);
  if (materials.length === 0) throw new Error("关联资料都不可用，请检查解析状态");

  const total = totalQuestions(input.typeCounts);
  if (total < 1) throw new Error("请至少设置一道题");

  const specs = computeBatchSpecs(materials, input.typeCounts, 0);
  if (specs.length === 0) throw new Error("资料内容为空，无法出题");

  const params: StoredParams = {
    typeCounts: input.typeCounts,
    difficulty: input.difficulty,
    ...(input.topic ? { topic: input.topic } : {}),
    ...(input.customPrompt ? { customPrompt: input.customPrompt } : {}),
    materialIds: materials.map((m) => m.id),
    round: 0,
    specs,
  };

  const job = await prisma.generationJob.create({
    data: {
      bankId,
      teacherId,
      status: "PENDING",
      params: JSON.parse(JSON.stringify(params)) as object,
      total,
      batches: specs.length,
    },
  });
  return view({ ...job, round: 0 });
}

/** 执行一批；返回最新状态。同一 job 的并发调用会被进程内锁挡住 */
export async function runGenerationStep(
  jobId: string,
  teacherId: string,
  bankId?: string,
  allOwners = false
): Promise<JobView> {
  const job = await prisma.generationJob.findFirst({
    where: {
      id: jobId,
      ...(allOwners ? {} : { teacherId }),
      ...(bankId ? { bankId } : {}),
    },
  });
  if (!job) throw new Error("出题任务不存在");
  if (job.status === "DONE" || job.status === "FAILED") return view(job);

  if (busyJobs.has(jobId)) return view(job);
  busyJobs.add(jobId);
  try {
    const params = job.params as unknown as StoredParams;
    const spec: BatchSpec | undefined = params.specs[job.doneBatches];

    // 没有下一批了：若全部批次均失败且零产出则置 FAILED，否则视缺口决定是否补题或收尾
    if (!spec) {
      if (job.created === 0 && job.error) {
        const failed = await prisma.generationJob.update({
          where: { id: jobId },
          data: { status: "FAILED" },
        });
        return view(failed);
      }
      const gap = job.total - job.created;
      if (gap > 0 && params.round < 2) {
        const materials = await loadMaterials(teacherId, params.materialIds, allOwners);
        const round = params.round + 1;
        const extra = computeBatchSpecs(materials, scaleCounts(params.typeCounts, gap), round);
        if (extra.length > 0) {
          const nextParams: StoredParams = {
            ...params,
            round,
            specs: params.specs.concat(
              extra.map((s, i) => ({ ...s, index: params.specs.length + i, total: params.specs.length + extra.length }))
            ),
          };
          const updated = await prisma.generationJob.update({
            where: { id: jobId },
            data: {
              status: "RUNNING",
              round,
              batches: nextParams.specs.length,
              params: JSON.parse(JSON.stringify(nextParams)) as object,
            },
          });
          return view(updated);
        }
      }
      const done = await prisma.generationJob.update({
        where: { id: jobId },
        data: { status: "DONE", error: gap > 0 ? `模型只生成了 ${job.created}/${job.total} 道，可再发起一次出题` : null },
      });
      return view(done);
    }

    await prisma.generationJob.update({ where: { id: jobId }, data: { status: "RUNNING" } });

    let created = 0;
    let stepError: string | null = null;
    let fatal = false;
    try {
      const system = buildGenerateSystemPrompt();
      const user = buildGenerateUserPrompt({
        sourceName: spec.sourceName,
        spec,
        difficulty: params.difficulty,
        ...(params.topic ? { topic: params.topic } : {}),
        ...(params.customPrompt ? { customPrompt: params.customPrompt } : {}),
      });
      const ai = await chatJSON<unknown>({ system, user, maxTokens: 6000 });
      const envelope = envelopeSchema.safeParse(ai);
      if (!envelope.success) throw new Error("模型没有返回合法的题目列表");

      const { questions, skipped } = normalizeGeneratedQuestions(envelope.data.questions);
      const wanted = totalQuestions(spec.typeCounts as TypeCounts);
      // 多出的题直接截断到本批配额，避免题型数量被模型带偏
      const limited = questions.slice(0, Math.max(1, wanted));
      const existing = await prisma.question.findMany({
        where: { bankId: job.bankId, status: { not: "RETIRED" } },
        select: { stem: true },
      });
      const { kept } = dedupeQuestions(limited, existing.map((q) => q.stem));
      if (kept.length > 0) {
        await prisma.question.createMany({
          data: kept.map((q) => ({
            bankId: job.bankId,
            type: q.type,
            stem: q.stem,
            options: q.options,
            answer: q.answer,
            analysis: q.analysis,
            difficulty: q.difficulty,
            chapter: q.chapter,
            points: 2,
            source: "AI" as const,
            aiModel: AI_MODEL,
            promptRev: PROMPT_REVISION,
            status: "DRAFT" as const,
            materialId: spec.materialId === "single" ? null : spec.materialId,
          })),
        });
      }
      created = kept.length;
      if (created === 0 && skipped > 0) stepError = `本批模型返回的 ${skipped} 道题均不合规或重复`;
    } catch (e) {
      if (e instanceof AiError) {
        fatal = e.kind === "no_key" || (e.kind === "http" && /\b(401|403)\b/.test(e.message));
        stepError = e.kind === "no_key" ? "未配置 DEEPSEEK_API_KEY" : `模型调用失败：${e.message.slice(0, 120)}`;
      } else {
        stepError = e instanceof Error ? e.message.slice(0, 160) : "生成失败";
      }
    }

    if (fatal) {
      const failed = await prisma.generationJob.update({
        where: { id: jobId },
        data: { status: "FAILED", error: stepError },
      });
      return view(failed);
    }

    const updated = await prisma.generationJob.update({
      where: { id: jobId },
      data: {
        created: { increment: created },
        doneBatches: { increment: 1 },
        error: stepError,
      },
    });
    return view(updated);
  } finally {
    busyJobs.delete(jobId);
  }
}

/** 列出该题库未完成的任务，供页面刷新后接着推进 */
export async function listActiveJobs(
  bankId: string,
  teacherId: string,
  allOwners = false
): Promise<JobView[]> {
  const jobs = await prisma.generationJob.findMany({
    where: {
      bankId,
      ...(allOwners ? {} : { teacherId }),
      status: { in: ["PENDING", "RUNNING"] },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  return jobs.map((j) => view(j));
}

export const generationInputSchema = z.object({
  typeCounts: z.object({
    SINGLE_CHOICE: z.number().int().min(0).max(20),
    MULTI_CHOICE: z.number().int().min(0).max(20),
    TRUE_FALSE: z.number().int().min(0).max(20),
    FILL_BLANK: z.number().int().min(0).max(20),
  }),
  difficulty: z.enum(DIFFICULTIES),
  topic: z.string().trim().max(200).optional(),
  customPrompt: z.string().trim().max(500).optional(),
});

/** 供 UI 展示：按份平均分配的题数 */
export function previewAllocation(materialCount: number, total: number): number[] {
  return allocateByMaterial(total, materialCount);
}
