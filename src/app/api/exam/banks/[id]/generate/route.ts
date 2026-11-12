/**
 * AI 出题：一次请求只生成**一批**（≤10 题），前端按 batchTotal 串行调用并显示进度。
 *
 * 为什么不一次生成全部：chatJSON 单次 90s 超时 / max_tokens 默认 4000，
 * 20 题一次性生成必然被截断；服务端无状态、不建任务表，编排放前端最省事。
 *
 * 参数每次都由服务端用 material.textContent 重新切块，前端只传 batchIndex，
 * 不传资料正文，避免伪造内容或绕过资料归属校验。
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { AiError, chatJSON } from "@/lib/ai/client";
import { jsonBadRequest, jsonError } from "@/lib/api-error";
import { loadOwnedBank, loadOwnedParsedMaterial } from "@/lib/exam/access";
import { computeBatchSpecs, totalQuestions, type TypeCounts } from "@/lib/exam/chunk";
import { buildGenerateSystemPrompt, buildGenerateUserPrompt } from "@/lib/exam/prompt";
import { normalizeGeneratedQuestions } from "@/lib/exam/questions";
import { MAX_QUESTIONS_PER_GENERATION } from "@/lib/exam/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const typeCountsSchema = z.object({
  SINGLE_CHOICE: z.number().int().min(0).max(MAX_QUESTIONS_PER_GENERATION),
  MULTI_CHOICE: z.number().int().min(0).max(MAX_QUESTIONS_PER_GENERATION),
  TRUE_FALSE: z.number().int().min(0).max(MAX_QUESTIONS_PER_GENERATION),
  FILL_BLANK: z.number().int().min(0).max(MAX_QUESTIONS_PER_GENERATION),
});

const bodySchema = z.object({
  materialId: z.string().min(1),
  batchIndex: z.number().int().min(0).max(20),
  typeCounts: typeCountsSchema,
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  topic: z.string().trim().max(200).optional(),
  customPrompt: z.string().trim().max(500).optional(),
});

/** 顶层必须是对象：chatJSON 强制 json_object，模型返回数组时这里直接兜住 */
const envelopeSchema = z.object({ questions: z.array(z.unknown()) });

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonBadRequest("请求体不是合法 JSON");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return jsonBadRequest(parsed.error.issues[0]?.message ?? "参数不合法");
    const { materialId, batchIndex, typeCounts, difficulty, topic, customPrompt } = parsed.data;

    const counts = typeCounts as TypeCounts;
    const total = totalQuestions(counts);
    if (total < 1 || total > MAX_QUESTIONS_PER_GENERATION) {
      return jsonBadRequest(`单次出题数量需在 1–${MAX_QUESTIONS_PER_GENERATION} 之间`);
    }

    const ownedBank = await loadOwnedBank(id);
    if (!ownedBank) return NextResponse.json({ ok: false, error: "题库不存在" }, { status: 404 });
    const ownedMaterial = await loadOwnedParsedMaterial(materialId);
    if (!ownedMaterial) return jsonBadRequest("资料不存在或尚未解析成功");

    const specs = computeBatchSpecs(ownedMaterial.material.textContent ?? "", counts);
    const spec = specs[batchIndex];
    if (!spec) return jsonBadRequest("批次编号超出范围，请重新规划出题参数");

    const system = buildGenerateSystemPrompt();
    const user = buildGenerateUserPrompt({
      sourceName: ownedMaterial.material.fileName,
      spec,
      difficulty,
      topic,
      customPrompt,
    });

    let ai: unknown;
    try {
      ai = await chatJSON<unknown>({ system, user, maxTokens: 6000 });
    } catch (e) {
      if (e instanceof AiError) {
        const msg = e.kind === "no_key"
          ? "未配置 DEEPSEEK_API_KEY，无法调用模型出题"
          : `模型调用失败：${e.message.slice(0, 160)}`;
        return NextResponse.json({ ok: false, error: msg }, { status: 502 });
      }
      throw e;
    }

    const envelope = envelopeSchema.safeParse(ai);
    if (!envelope.success) {
      return NextResponse.json({ ok: false, error: "模型没有返回合法的题目列表，请重试" }, { status: 502 });
    }
    const { questions, skipped } = normalizeGeneratedQuestions(envelope.data.questions);

    return NextResponse.json({
      ok: true,
      batchIndex,
      batchTotal: specs.length,
      charCount: spec.charCount,
      questions,
      skipped,
      model: true,
    });
  } catch (err) {
    return jsonError(err);
  }
}
