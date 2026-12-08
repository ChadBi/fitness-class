/**
 * AI 配置与调用封装（OpenAI 兼容协议）
 *
 * 密钥只从服务器环境变量读取（.env 的 DEEPSEEK_API_KEY），
 * 不进数据库、不进前端、不打日志。未配置时全部走静态模板降级。
 *
 * 关于思考模式：
 *   新版模型（如 deepseek-v4.1-flash）默认先输出 reasoning_content，
 *   与正文共用 max_tokens 预算，长 prompt 下会把预算吃光导致正文被截断。
 *   实测 `reasoning_effort: "none"` 能完全关闭思考（耗时 7s→3s，
 *   completion_tokens 1000+→300 以内）；`low` / `minimal` 仍然会思考。
 *   这里同时下发 reasoning_effort 与 thinking.type=disabled 两种写法，
 *   兼容不同厂商；若服务端不认这两个字段会 400，则自动去掉重试。
 */

export const AI_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
/**
 * 备用模型：主模型线路不可用（503 no_available_channel）时自动顶上，
 * 而不是直接退回系统模板。服务商的模型分组是动态的，单模型经常临时没线路。
 */
const FALLBACK_MODEL = process.env.AI_MODEL_FALLBACK || "deepseek-v4.1-flash";
const BASE_URL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
/**
 * 单次调用超时。默认 90 秒。
 *
 * 原来写死 40 秒，本地生成班级简报要 22 秒，看着够用；
 * 但服务器到服务商的线路更慢，实测会顶到 40 秒被掐断，于是每次点击都降级成模板。
 * 线上可用 AI_TIMEOUT_MS 覆盖（nginx 的 proxy_read_timeout 要相应放宽）。
 */
const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 90_000;

/** off | low | medium | high —— off 表示完全关闭思考 */
const REASONING = (process.env.AI_REASONING || "off").toLowerCase();

export function aiConfig() {
  const key = process.env.DEEPSEEK_API_KEY?.trim() ?? "";
  return {
    enabled: key.length > 0,
    model: AI_MODEL,
    baseUrl: BASE_URL,
    reasoning: REASONING,
    /** 只暴露是否已配置与模型名，绝不把 key 传到客户端 */
    keyHint: key ? `${key.slice(0, 4)}••••${key.slice(-4)}` : "",
  };
}

export class AiError extends Error {
  constructor(
    msg: string,
    readonly kind: "no_key" | "timeout" | "network" | "http" | "parse" | "shape"
  ) {
    super(msg);
    this.name = "AiError";
  }
}

interface ChatOptions {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}

/** 思考相关参数：off 时两种写法都发，兼容不同厂商 */
function reasoningParams(): Record<string, unknown> {
  if (REASONING === "off") {
    return { reasoning_effort: "none", thinking: { type: "disabled" } };
  }
  return { reasoning_effort: REASONING };
}

/** 进程级标记：某次被 400 拒绝后不再发送思考参数 */
let reasoningSupported = true;

/**
 * 运行时统计，便于诊断格式遵循情况。
 * 进程内累计，重启归零。
 */
export const aiStats = {
  /** 总调用次数（含重试） */
  calls: 0,
  /** 因格式问题触发重试的次数 */
  retries: 0,
  /** 重试后仍失败、最终抛出的次数 */
  failures: 0,
  reset() {
    this.calls = 0;
    this.retries = 0;
    this.failures = 0;
  },
};

async function post(
  url: string,
  key: string,
  body: Record<string, unknown>,
  signal: AbortSignal
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal,
  });
}

/** 重试时追加的强约束（只对格式问题重试） */
const STRICT_SUFFIX = `

【重要 · 上一次输出不是合法 JSON】
你上一次的输出无法被程序解析。这一次必须严格满足：
1. 第一个字符必须是 {，最后一个字符必须是 }
2. 不得输出任何 markdown 标题、表格、分号编号、粗体（**）或解释文字
3. 所有字符串字段内部不要换行`;

/** 单次调用 */
async function attemptOnce<T>(opts: ChatOptions, strict: boolean, model?: string): Promise<T> {
  const cfg = aiConfig();
  const key = process.env.DEEPSEEK_API_KEY!;
  const url = `${cfg.baseUrl}/chat/completions`;
  const base: Record<string, unknown> = {
    model: model || cfg.model,
    messages: [
      { role: "system", content: strict ? opts.system + STRICT_SUFFIX : opts.system },
      { role: "user", content: opts.user },
    ],
    temperature: strict ? 0.1 : opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? 4000,
    response_format: { type: "json_object" },
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

  try {
    let res = await post(
      url,
      key,
      { ...base, ...(reasoningSupported ? reasoningParams() : {}) },
      ctrl.signal
    );

    // 服务端不认思考参数时，去掉后重试一次，之后本进程不再发送
    if (res.status === 400 && reasoningSupported) {
      const text = await res
        .clone()
        .text()
        .catch(() => "");
      if (/reasoning_effort|thinking|unsupported|unknown|invalid.?param/i.test(text)) {
        reasoningSupported = false;
        res = await post(url, key, base, ctrl.signal);
      }
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new AiError(`模型接口返回 ${res.status}: ${text.slice(0, 200)}`, "http");
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string; reasoning_content?: string };
        finish_reason?: string;
      }>;
      usage?: { completion_tokens?: number };
    };
    const choice = json.choices?.[0];
    const content = choice?.message?.content;

    if (!content) {
      const truncated = choice?.finish_reason === "length";
      throw new AiError(
        truncated
          ? "输出被截断：token 预算不足，正文为空。可调大 max_tokens 或关闭思考模式"
          : "返回内容为空",
        "parse"
      );
    }

    // 有些模型会把 JSON 包在 ```json ``` 里，先剥掉围栏再解析
    const cleaned = content
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();

    try {
      return JSON.parse(cleaned) as T;
    } catch {
      // 兜底：模型有时会在 JSON 前后加说明文字，尝试截取第一个 { 到最后一个 }
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(cleaned.slice(start, end + 1)) as T;
        } catch {
          /* 继续走报错 */
        }
      }
      const preview = cleaned.slice(0, 160).replace(/\s+/g, " ");
      const why = choice?.finish_reason === "length" ? "（输出被 max_tokens 截断）" : "";
      throw new AiError(`返回内容不是合法 JSON${why}：${preview}`, "parse");
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw new AiError("调用超时", "timeout");
    }
    throw new AiError(e instanceof Error ? e.message : "调用失败", "network");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 调用模型并强制返回 JSON 对象。
 *
 * 思考关闭后模型偶尔会不遵守 response_format（实测约 3% 概率写成 markdown），
 * 因此对「格式解析失败」自动重试一次，并追加更强的格式约束 + 降低温度。
 * 网络层错误（DNS 抖动、连接被重置）也重试一次；超时、HTTP 错误码、未配置密钥不重试。
 */
export async function chatJSONWithModel<T>(
  opts: ChatOptions & { retries?: number }
): Promise<{ data: T; model: string }> {
  const cfg = aiConfig();
  if (!cfg.enabled) throw new AiError("未配置 DEEPSEEK_API_KEY", "no_key");

  const maxRetries = opts.retries ?? 1;
  let lastErr: unknown;
  let useModel = AI_MODEL;
  let switched = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      aiStats.calls++;
      const data = await attemptOnce<T>(opts, attempt > 0, useModel);
      return { data, model: useModel };
    } catch (e) {
      lastErr = e;
      const kind = e instanceof AiError ? e.kind : "network";
      const msg = e instanceof Error ? e.message : "";

      // 该模型当前没有可用线路 → 换备用模型再试一次，别直接降级成模板
      if (!switched && FALLBACK_MODEL && FALLBACK_MODEL !== useModel && /no_available_channel|503|404/.test(msg)) {
        switched = true;
        useModel = FALLBACK_MODEL;
        aiStats.retries++;
        console.warn(`[ai] 模型 ${AI_MODEL} 无可用线路，改用 ${FALLBACK_MODEL} 重试`);
        continue;
      }
      const isFormatIssue = kind === "parse";
      /**
       * 网络层错误也重试一次。
       * 服务器上出现过 DNS 偶发 EAI_AGAIN，重试一次基本就过去了；
       * HTTP 错误码（如 401/400）、超时（已等 25 秒）和未配置密钥不重试，重试没意义。
       */
      const isTransientNetwork = kind === "network";
      if ((!isFormatIssue && !isTransientNetwork) || attempt === maxRetries) {
        aiStats.failures++;
        throw e;
      }
      aiStats.retries++;
      if (isTransientNetwork) {
        // 稍等再试，避开瞬时的 DNS / 连接抖动
        await new Promise((r) => setTimeout(r, 800));
      }
      // 格式问题 → 下一次会带上更强的格式约束
    }
  }
  throw lastErr;
}

export async function chatJSON<T>(opts: ChatOptions & { retries?: number }): Promise<T> {
  const { data } = await chatJSONWithModel<T>(opts);
  return data;
}

/** 连通性测试：只发一句极短请求 */
export async function pingAI(): Promise<{ ok: boolean; message: string; ms: number }> {
  const t0 = Date.now();
  try {
    await chatJSON<{ ok: boolean }>({
      system: "只输出 JSON。",
      user: '返回 {"ok":true}',
      maxTokens: 200,
    });
    return { ok: true, message: "连接正常", ms: Date.now() - t0 };
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "未知错误";
    return { ok: false, message: msg, ms: Date.now() - t0 };
  }
}
