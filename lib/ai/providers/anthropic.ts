import Anthropic from "@anthropic-ai/sdk";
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
 * Tier → model. `fast` keeps the model the prayer route shipped with
 * (Haiku 4.5, chosen for cost and speed); `quality` is the current Opus.
 * Override per deployment with ANTHROPIC_MODEL_FAST / ANTHROPIC_MODEL_QUALITY.
 */
export const ANTHROPIC_DEFAULT_MODELS: Readonly<Record<Tier, string>> = {
  fast: "claude-haiku-4-5",
  quality: "claude-opus-5",
};

const DEFAULT_MAX_TOKENS = 1024;
const PROVIDER = "anthropic";

/**
 * Claude 4.6 and later (and every Claude 5 model) reject sampling parameters
 * with a 400, so `temperature` is only forwarded to models that accept it.
 */
const REJECTS_TEMPERATURE = /^claude-(?:opus|sonnet)-4-[6-9]|^claude-[a-z]+-5(?:-|$)/;

export function acceptsTemperature(model: string): boolean {
  return !REJECTS_TEMPERATURE.test(model);
}

export interface AnthropicOptions {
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
 * The Anthropic adapter. Configured like the DeepSeek one: `logLevel: "off"`
 * overrides ANTHROPIC_LOG so the SDK never logs request bodies, and
 * `maxRetries: 0` leaves retries to `lib/ai/index.ts`.
 */
export function createAnthropicProvider(opts: AnthropicOptions): Provider {
  const models: Record<Tier, string> = {
    fast: opts.models?.fast || ANTHROPIC_DEFAULT_MODELS.fast,
    quality: opts.models?.quality || ANTHROPIC_DEFAULT_MODELS.quality,
  };
  const client = new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL,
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
      let res: Anthropic.Message;
      try {
        res = await client.messages.create({
          model,
          max_tokens: args.maxTokens ?? DEFAULT_MAX_TOKENS,
          // Anthropic takes the system prompt as a top-level field. It is
          // rendered before `messages`, so it is the stable cache prefix.
          system: args.system,
          messages: args.messages,
          ...(args.temperature !== undefined && acceptsTemperature(model)
            ? { temperature: args.temperature }
            : {}),
        }, { timeout: opts.timeoutMs ?? DEFAULT_TIMEOUTS[args.tier] });
      } catch (err) {
        throw toAiError(err);
      }
      // A refusal (`stop_reason: "refusal"`) arrives as a 200 with no text
      // blocks, so it surfaces here as an empty string, exactly as an empty
      // DeepSeek completion would. Callers treat empty text as "no answer".
      const text = res.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("");
      return {
        text,
        usage: {
          // Cached prompt tokens are still input tokens; report the whole prompt.
          inputTokens:
            res.usage.input_tokens +
            (res.usage.cache_creation_input_tokens ?? 0) +
            (res.usage.cache_read_input_tokens ?? 0),
          outputTokens: res.usage.output_tokens,
        },
        provider: PROVIDER,
        model: res.model || model,
      };
    },
  };
}

function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiError({ kind: "timeout", provider: PROVIDER, cause: err });
  }
  if (err instanceof Anthropic.APIConnectionError) {
    // Unreachable host or dropped connection: transient, so treated like a server fault.
    return new AiError({ kind: "server", provider: PROVIDER, cause: err });
  }
  if (err instanceof Anthropic.APIError) {
    return new AiError({
      kind: kindForStatus(err.status),
      provider: PROVIDER,
      status: err.status,
      cause: err,
    });
  }
  return new AiError({ kind: "unknown", provider: PROVIDER, cause: err });
}
