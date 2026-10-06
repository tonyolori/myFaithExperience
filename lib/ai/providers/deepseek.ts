import OpenAI from "openai";
import {
  AiError,
  DEFAULT_TIMEOUTS,
  kindForStatus,
  type CompleteArgs,
  type CompleteResult,
  type Provider,
  type Tier,
} from "../types";

/**
 * Tier → model. Checked against https://api-docs.deepseek.com on 2026-09-17:
 * the models the docs list are `deepseek-flash` (served by DeepSeek-V4.1-Flash)
 * and `deepseek-v4-pro`. `deepseek-v4-flash` is only a legacy alias for a
 * retired model, and `deepseek-chat` / `deepseek-reasoner` are retired: none
 * of those belong here. Override per deployment with DEEPSEEK_MODEL_FAST /
 * DEEPSEEK_MODEL_QUALITY.
 */
export const DEEPSEEK_DEFAULT_MODELS: Readonly<Record<Tier, string>> = {
  fast: "deepseek-flash",
  quality: "deepseek-v4-pro",
};

export const DEEPSEEK_DEFAULT_BASE_URL = "https://api.deepseek.com";

const DEFAULT_MAX_TOKENS = 1024;

/**
 * DeepSeek counts thinking against max_tokens. Its documentation does not
 * say so; the usage report does. Measured on 2026-09-19: an authoring draft
 * sent with max_tokens 2048 spent all 2048 on reasoning and returned no
 * answer (finish_reason "length", reasoning_tokens 2048). With room, the same
 * request reasoned for ~4,700 tokens and answered in ~480.
 *
 * Callers ask for the length of the answer they want, which is what maxTokens
 * means for every provider. With thinking on, this adapter adds room for the
 * reasoning on top, so no call site has to know which vendor thinks aloud.
 */
export const THINKING_ALLOWANCE = 12_000;
const PROVIDER = "deepseek";

export interface DeepSeekOptions {
  apiKey: string;
  baseURL?: string;
  models?: Partial<Record<Tier, string | undefined>>;
  /**
   * Per attempt, in milliseconds, for every tier. Unset, each tier uses
   * DEFAULT_TIMEOUTS. Retries are handled in lib/ai/index.ts.
   */
  timeoutMs?: number;
  /** Test seam: a fake transport. */
  fetch?: typeof fetch;
}

/**
 * DeepSeek speaks the OpenAI chat-completions dialect, so this adapter is the
 * `openai` SDK pointed at DeepSeek's base URL. The SDK is configured so that
 * nothing it does can surface a user's text: `logLevel: "off"` overrides the
 * OPENAI_LOG environment variable (at `debug` the SDK logs request options,
 * which include the message bodies), the key and base URL are passed
 * explicitly so OPENAI_API_KEY / OPENAI_BASE_URL are never read, and
 * `maxRetries: 0` keeps the retry policy in one place (`lib/ai/index.ts`).
 */
export function createDeepSeekProvider(opts: DeepSeekOptions): Provider {
  const models: Record<Tier, string> = {
    fast: opts.models?.fast || DEEPSEEK_DEFAULT_MODELS.fast,
    quality: opts.models?.quality || DEEPSEEK_DEFAULT_MODELS.quality,
  };
  const client = new OpenAI({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL || DEEPSEEK_DEFAULT_BASE_URL,
    timeout: opts.timeoutMs ?? DEFAULT_TIMEOUTS.fast,
    maxRetries: 0,
    logLevel: "off",
    fetch: opts.fetch,
  });

  return {
    name: PROVIDER,
    models,
    async complete(args: CompleteArgs): Promise<CompleteResult> {
      const model = models[args.tier];
      let res: OpenAI.Chat.Completions.ChatCompletion;
      try {
        res = await client.chat.completions.create({
          model,
          // OpenAI-compatible APIs take the system prompt as the first message.
          // DeepSeek's context cache is automatic and prefix-based, so the
          // stable system prompt goes first and the caller's variable text last.
          messages: [{ role: "system", content: args.system }, ...args.messages],
          // The fast tier runs without thinking (below); quality keeps it.
          max_tokens: (args.maxTokens ?? DEFAULT_MAX_TOKENS) + (args.tier === "quality" ? THINKING_ALLOWANCE : 0),
          ...(args.temperature !== undefined ? { temperature: args.temperature } : {}),
          stream: false,
          // DeepSeek-specific: thinking mode is on by default. The fast tier
          // exists for short, latency-sensitive answers, so it runs without
          // thinking; the quality tier keeps the server's default.
          ...(args.tier === "fast" ? { thinking: { type: "disabled" } } : {}),
        } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        { timeout: opts.timeoutMs ?? DEFAULT_TIMEOUTS[args.tier] });
      } catch (err) {
        throw toAiError(err);
      }
      const choice = res.choices?.[0];
      return {
        text: choice?.message?.content ?? "",
        usage: {
          inputTokens: res.usage?.prompt_tokens ?? 0,
          outputTokens: res.usage?.completion_tokens ?? 0,
        },
        provider: PROVIDER,
        model: res.model || model,
      };
    },
  };
}

function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new AiError({ kind: "timeout", provider: PROVIDER, cause: err });
  }
  if (err instanceof OpenAI.APIConnectionError) {
    // Unreachable host or dropped connection: transient, so treated like a server fault.
    return new AiError({ kind: "server", provider: PROVIDER, cause: err });
  }
  if (err instanceof OpenAI.APIError) {
    return new AiError({
      kind: kindForStatus(err.status),
      provider: PROVIDER,
      status: err.status,
      cause: err,
    });
  }
  return new AiError({ kind: "unknown", provider: PROVIDER, cause: err });
}
