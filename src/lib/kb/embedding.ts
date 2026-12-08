/**
 * 向量化客户端（OpenAI 兼容 /embeddings 接口）。
 *
 * 默认对接千问百炼 DashScope 兼容端点与 qwen3.7-text-embedding（1024 维）。
 * 实测千问接口单批上限 20 条，因此批量上限固定为 16。
 * 未配置 EMBEDDING_API_KEY 时自动降级为关键词检索，不阻塞系统使用。
 */

export const EMBEDDING_BATCH_SIZE = 16;
const EMBEDDING_TIMEOUT_MS = 30_000;

export function embeddingConfig() {
  const apiKey = process.env.EMBEDDING_API_KEY?.trim() ?? "";
  const baseUrl = (
    process.env.EMBEDDING_BASE_URL?.trim() || "https://dashscope.aliyuncs.com/compatible-mode/v1"
  ).replace(/\/+$/, "");
  const model = process.env.EMBEDDING_MODEL?.trim() || "qwen3.7-text-embedding";
  const dimRaw = Number(process.env.EMBEDDING_DIM || 1024);
  const dim = Number.isFinite(dimRaw) && dimRaw > 0 ? Math.floor(dimRaw) : 1024;
  return {
    enabled: apiKey.length > 0,
    apiKey,
    baseUrl,
    model,
    dim,
  };
}

/** 校验并序列化为 pgvector 字面量 `[0.1,0.2,...]` */
export function toVectorLiteral(vec: number[], expectedDim = embeddingConfig().dim): string {
  if (!Array.isArray(vec) || vec.length !== expectedDim) {
    throw new Error(`向量维度不匹配：期望 ${expectedDim}，实际 ${vec?.length ?? 0}`);
  }
  const nums = vec.map((v) => {
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new Error("向量包含非法数值");
    }
    return v;
  });
  return `[${nums.join(",")}]`;
}

async function embedBatch(inputs: string[]): Promise<{ vectors: number[][]; model: string }> {
  const cfg = embeddingConfig();
  if (!cfg.enabled) throw new Error("未配置 EMBEDDING_API_KEY");

  const url = `${cfg.baseUrl}/embeddings`;
  const body = JSON.stringify({
    model: cfg.model,
    input: inputs,
    dimensions: cfg.dim,
  });

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), EMBEDDING_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body,
        signal: ctrl.signal,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const err = new Error(`向量接口返回 ${res.status}: ${text.slice(0, 160)}`);
        if (res.status >= 500 && attempt === 0) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw err;
      }

      const json = (await res.json()) as {
        model?: string;
        data?: Array<{ index?: number; embedding?: number[] }>;
      };
      const items = (json.data ?? []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (items.length !== inputs.length) {
        throw new Error(`向量返回条数不匹配：期望 ${inputs.length}，实际 ${items.length}`);
      }
      const vectors = items.map((it) => {
        if (!Array.isArray(it.embedding) || it.embedding.length !== cfg.dim) {
          throw new Error(`向量维度异常：期望 ${cfg.dim}，实际 ${it.embedding?.length ?? 0}`);
        }
        return it.embedding;
      });
      return { vectors, model: json.model || cfg.model };
    } catch (e) {
      lastErr = e;
      if (attempt === 0 && (!(e instanceof Error) || !e.message.startsWith("向量接口返回 4"))) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("向量调用失败");
}

export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; model: string }> {
  if (texts.length === 0) return { vectors: [], model: embeddingConfig().model };
  const all: number[][] = [];
  let model = embeddingConfig().model;
  for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE).map((t) => t.slice(0, 6000) || " ");
    const res = await embedBatch(batch);
    model = res.model;
    all.push(...res.vectors);
  }
  return { vectors: all, model };
}
