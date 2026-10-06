/**
 * Provider-agnostic text completion.
 *
 * Call sites import `complete()` from `@/lib/ai` and describe what they want
 * (a system prompt, messages, a tier). Which vendor answers is decided by the
 * AI_PROVIDER environment variable in `lib/ai/index.ts`. Nothing outside
 * `lib/ai/providers/` may import a vendor SDK; ESLint (`no-restricted-imports`)
 * and `tests/unit/ai/no-vendor-imports.test.ts` both enforce that.
 */

export type Role = "user" | "assistant";

/**
 * Call sites ask for a tier, never a model. Each provider maps the tier to a
 * concrete model in one table (env-overridable), so a vendor rename is a
 * config change, not a code search.
 */
export type Tier = "fast" | "quality";

/**
 * How long one attempt may take, per tier. `fast` serves a web request with
 * a person waiting, so it gives up quickly and lets the retry policy try
 * again. `quality` runs locally (drafting, evals) on a reasoning model that
 * can think for a minute or more before it writes; 25 seconds cut every
 * draft off before it started.
 */
export const DEFAULT_TIMEOUTS: Readonly<Record<Tier, number>> = {
  fast: 25_000,
  // A measured draft took 70 seconds, most of it reasoning.
  quality: 240_000,
};

export interface Message {
  role: Role;
  content: string;
}

export interface CompleteArgs {
  /** Always a separate field, never a message: adapters place it per vendor. */
  system: string;
  messages: Message[];
  tier: Tier;
  maxTokens?: number;
  temperature?: number;
}

export interface CompleteResult {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
  provider: string;
  /** The concrete model that actually answered, as reported by the vendor. */
  model: string;
}

export type AiErrorKind = "rate_limit" | "timeout" | "invalid_request" | "server" | "unknown";

/** Kinds worth another attempt. `invalid_request` never is; `unknown` is not risked. */
export const RETRYABLE_KINDS: ReadonlySet<AiErrorKind> = new Set<AiErrorKind>([
  "rate_limit",
  "timeout",
  "server",
]);

/**
 * One error type for every provider. The message is fixed text built from the
 * kind and status; the vendor's own error body (which can echo the request)
 * is kept on `cause` and is never part of `message`, so logging `err.message`
 * can't leak what a user typed.
 */
export class AiError extends Error {
  readonly kind: AiErrorKind;
  readonly provider: string;
  readonly status: number | undefined;

  constructor(opts: { kind: AiErrorKind; provider: string; status?: number; cause?: unknown }) {
    super(`${opts.provider}: ${opts.kind}${opts.status ? ` (HTTP ${opts.status})` : ""}`, {
      cause: opts.cause,
    });
    this.name = "AiError";
    this.kind = opts.kind;
    this.provider = opts.provider;
    this.status = opts.status;
  }

  get retryable(): boolean {
    return RETRYABLE_KINDS.has(this.kind);
  }
}

/** Thrown by the selector when AI_PROVIDER or the selected provider's key is missing or invalid. */
export class AiConfigError extends Error {
  /** The environment variable at fault, for a log line that names it. */
  readonly variable: string;

  constructor(message: string, variable: string) {
    super(message);
    this.name = "AiConfigError";
    this.variable = variable;
  }
}

/**
 * HTTP status → error kind. Shared by both adapters; the vendors agree on the
 * meaning of these codes (DeepSeek documents 400/401/402/422/429/500/503,
 * Anthropic 400/401/403/404/413/429/500/529).
 */
export function kindForStatus(status: number | undefined): AiErrorKind {
  if (status === undefined) return "unknown";
  if (status === 408) return "timeout";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "server";
  if (status >= 400) return "invalid_request";
  return "unknown";
}

export interface Provider {
  readonly name: string;
  /** The tier → model table in force for this instance. */
  readonly models: Readonly<Record<Tier, string>>;
  complete(args: CompleteArgs): Promise<CompleteResult>;
}
