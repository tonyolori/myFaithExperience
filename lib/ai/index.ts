import { createAnthropicProvider } from "./providers/anthropic";
import { createDeepSeekProvider } from "./providers/deepseek";
import {
  AiConfigError,
  AiError,
  type CompleteArgs,
  type CompleteResult,
  type Provider,
} from "./types";

export * from "./types";

export const PROVIDER_NAMES = ["deepseek", "anthropic"] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];

type Env = Record<string, string | undefined>;

export interface ProviderOptions {
  /** Test seam: a fake transport handed to whichever adapter is selected. */
  fetch?: typeof fetch;
}

/**
 * Builds the provider named by AI_PROVIDER (default `deepseek`). The selected
 * provider's key must be present; the error names the missing variable so the
 * operator can fix it without reading code. Switching providers is an
 * environment change only.
 */
export function providerFromEnv(env: Env = process.env, options: ProviderOptions = {}): Provider {
  const name = (env.AI_PROVIDER ?? "deepseek").trim().toLowerCase();
  switch (name) {
    case "deepseek": {
      const apiKey = env.DEEPSEEK_API_KEY;
      if (!apiKey) {
        throw new AiConfigError(
          "AI_PROVIDER is deepseek but DEEPSEEK_API_KEY is not set",
          "DEEPSEEK_API_KEY",
        );
      }
      return createDeepSeekProvider({
        apiKey,
        baseURL: env.DEEPSEEK_BASE_URL,
        models: { fast: env.DEEPSEEK_MODEL_FAST, quality: env.DEEPSEEK_MODEL_QUALITY },
        fetch: options.fetch,
      });
    }
    case "anthropic": {
      const apiKey = env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        throw new AiConfigError(
          "AI_PROVIDER is anthropic but ANTHROPIC_API_KEY is not set",
          "ANTHROPIC_API_KEY",
        );
      }
      return createAnthropicProvider({
        apiKey,
        models: { fast: env.ANTHROPIC_MODEL_FAST, quality: env.ANTHROPIC_MODEL_QUALITY },
        fetch: options.fetch,
      });
    }
    default:
      throw new AiConfigError(
        `AI_PROVIDER must be one of ${PROVIDER_NAMES.join(", ")} (got "${name}")`,
        "AI_PROVIDER",
      );
  }
}

export interface RetryOptions {
  /** Attempts after the first. */
  retries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_RETRY: Required<RetryOptions> = {
  retries: 2,
  baseDelayMs: 250,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Retries `fn` on `rate_limit`, `timeout` and `server` errors with exponential
 * backoff (250ms, 750ms, ... plus jitter). `invalid_request` and `unknown`
 * errors, and anything that isn't an AiError, are thrown straight away.
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { retries, baseDelayMs, sleep } = { ...DEFAULT_RETRY, ...options };
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const retryable = err instanceof AiError && err.retryable;
      if (!retryable || attempt >= retries) throw err;
      const delay = baseDelayMs * 3 ** attempt + Math.floor(Math.random() * 100);
      await sleep(delay);
    }
  }
}

/** A `complete()` bound to one provider, with the standard retry policy. */
export function createComplete(
  provider: Provider,
  retry: RetryOptions = {},
): (args: CompleteArgs) => Promise<CompleteResult> {
  return (args) => withRetry(() => provider.complete(args), retry);
}

let selected: Provider | null = null;

/**
 * The provider selected from the environment, created on first use and then
 * reused for the life of the process. Configuration errors are thrown on
 * every call until the environment is fixed.
 */
export function getProvider(): Provider {
  selected ??= providerFromEnv();
  return selected;
}

/** Test seam: forget the selected provider so the next call re-reads the environment. */
export function resetProvider(): void {
  selected = null;
}

/** Provider-agnostic completion: the one function call sites use. */
export function complete(args: CompleteArgs): Promise<CompleteResult> {
  return withRetry(() => getProvider().complete(args));
}
