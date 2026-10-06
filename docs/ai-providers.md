# AI providers

`POST /api/prayer` gets its prayers from a model vendor chosen by configuration,
not by code. Everything that talks to a model goes through one function,
`complete()` in [`lib/ai/index.ts`](../lib/ai/index.ts); the vendor SDKs live
only under [`lib/ai/providers/`](../lib/ai/providers/). DeepSeek is the
configured provider. Anthropic is a live, tested alternative that one
environment variable switches back on.

## The interface

```ts
import { complete } from "@/lib/ai";

type Role = "user" | "assistant";
type CompleteArgs = {
  system: string;                                 // always a separate field, never a message
  messages: { role: Role; content: string }[];
  tier: "fast" | "quality";                       // never a model name
  maxTokens?: number;                             // default 1024
  temperature?: number;                           // omitted unless set
};
type CompleteResult = {
  text: string;                                   // "" when the model answered with nothing
  usage: { inputTokens: number; outputTokens: number };
  provider: string;                               // "deepseek" | "anthropic"
  model: string;                                  // the concrete model that answered
};
function complete(args: CompleteArgs): Promise<CompleteResult>;
```

Design rules, each enforced by a test:

- **Call sites ask for a tier.** `fast` and `quality` map to concrete models per
  provider in one table (below), overridable from the environment. A vendor
  rename is a redeploy with a new value, not a code search.
- **`system` is first-class.** Anthropic takes it as a top-level field; DeepSeek's
  OpenAI-compatible API wants it as the first message. The adapters do that;
  no call site knows which.
- **One result shape.** `choices[0].message.content` + `usage.prompt_tokens`
  (DeepSeek) and `content[].text` + `usage.input_tokens` (Anthropic, cached
  tokens included) both come back as `CompleteResult`. An empty answer, such
  as an Anthropic refusal or a DeepSeek empty completion, is `text: ""`, not
  an error, so callers decide what "nothing" means for them.
- **One error type.** `AiError` with `kind: "rate_limit" | "timeout" |
  "invalid_request" | "server" | "unknown"`, `status`, `provider` and the
  vendor error on `cause`. Its `message` is fixed text (`deepseek: rate_limit
  (HTTP 429)`); the vendor's message, which can echo the request, is never in it.
- **Retries in one place.** `complete()` retries `rate_limit`, `timeout` and
  `server` twice with backoff (250 ms, 750 ms, plus jitter). `invalid_request`
  and `unknown` are thrown straight away. Both SDK clients run with their own
  retries off so this is the only policy.
- **No SDK types leak.** ESLint `no-restricted-imports` forbids `openai` and
  `@anthropic-ai/sdk` outside `lib/ai/providers/`, and
  `tests/unit/ai/no-vendor-imports.test.ts` scans the tree for the same.

Status → kind, for both vendors: 429 → `rate_limit`; 408 and SDK timeouts →
`timeout`; other 4xx (400, 401, 402, 403, 404, 413, 422) → `invalid_request`;
5xx (500, 502, 503, 529) and dropped connections → `server`.

## Tier → model

| Tier      | DeepSeek (`AI_PROVIDER=deepseek`)  | Anthropic (`AI_PROVIDER=anthropic`) |
| --------- | ---------------------------------- | ----------------------------------- |
| `fast`    | `deepseek-flash` (V4.1-Flash), thinking off | `claude-haiku-4-5`         |
| `quality` | `deepseek-v4-pro`, server default thinking  | `claude-opus-5`            |
| Override  | `DEEPSEEK_MODEL_FAST`, `DEEPSEEK_MODEL_QUALITY` | `ANTHROPIC_MODEL_FAST`, `ANTHROPIC_MODEL_QUALITY` |

`/api/prayer` uses `fast`. The local authoring tool and the evals use
`quality` (see [retrieval.md](./retrieval.md)).

Each tier has its own per-attempt timeout (`DEFAULT_TIMEOUTS` in
`lib/ai/types.ts`):

| Tier | Timeout per attempt | Why |
| --- | --- | --- |
| `fast` | 25 s | A person is waiting on a web request; give up and let the retry policy try again |
| `quality` | 240 s | Local drafting on a reasoning model. A measured draft took 70 s, most of it thinking; the original 25 s cut every draft off |

### Reasoning counts against `max_tokens` on DeepSeek

**Not in DeepSeek's documentation, found by measurement on 2026-09-19.** With
thinking on, which is the default and what `quality` uses, the reasoning
tokens are taken out of `max_tokens`. An authoring draft sent with
`max_tokens: 2048` spent all 2,048 on reasoning and came back with an empty
answer: `finish_reason: "length"`, `reasoning_tokens: 2048`. With room, the
same request reasoned for about 4,700 tokens and answered in about 480.

`maxTokens` in `CompleteArgs` means the length of the *answer* for every
provider. So on the `quality` tier the DeepSeek adapter adds
`THINKING_ALLOWANCE` (12,000 tokens) to `max_tokens`, and no call site needs
to know which vendor thinks aloud. The cost is small: output on
`deepseek-v4-pro` is $1.98–3.96 per million tokens, so a draft's reasoning
costs about two cents at most.

DeepSeek names were checked against <https://api-docs.deepseek.com> on
2026-09-17. **Two details differ from the migration brief**, and the code
follows the docs:

- The brief mapped `fast` to `deepseek-v4-flash`. The docs now list
  `deepseek-flash` as the model; `deepseek-v4-flash` is a legacy alias for a
  retired model whose requests are served by V4.1-Flash. The adapter uses
  `deepseek-flash`. Set `DEEPSEEK_MODEL_FAST=deepseek-v4-flash` if the alias
  is ever wanted; nothing else changes.
- `deepseek-v4-pro` matches the brief. DeepSeek has announced it will keep
  serving it after 14 September 2026 at unchanged pricing.
- `deepseek-chat` and `deepseek-reasoner` are retired and are not used anywhere.

Other DeepSeek facts the adapter relies on, verified the same day: base URL
`https://api.deepseek.com`, `POST /chat/completions`, OpenAI-compatible
request and response; thinking mode is **on by default** (the `fast` tier
sends `thinking: { type: "disabled" }` because a prayer needs no reasoning
budget and the route has a 25-second timeout); context caching is automatic
and prefix-based; documented errors are 400, 401, 402, 422, 429, 500, 503.
There is **no embeddings endpoint**, and nothing here asks DeepSeek for one:
the retrieval pipeline computes its vectors locally with an ONNX model. See
[retrieval.md](./retrieval.md).

## Switching provider

1. Set `AI_PROVIDER=anthropic` (or `deepseek`) and make sure that provider's
   key is present: `ANTHROPIC_API_KEY` or `DEEPSEEK_API_KEY`.
2. Redeploy. The provider is read from the environment on the first request
   after start-up and reused for the life of the process.
3. Run the re-tests below.

No code changes. If the key for the selected provider is missing, the route
answers 503 and logs one line naming the variable:
`{"level":"error","route":"/api/prayer","event":"ai_unconfigured","errorName":"AiConfigError","variable":"DEEPSEEK_API_KEY"}`.
A value of `AI_PROVIDER` other than `deepseek` or `anthropic` fails the same way.

## What to re-test after a switch

Model behaviour is not portable, even with the same prompt. Two things need
a fresh look every time the provider or the model changes:

1. **Voice.** The prayer must be 60–120 words of plain, warm, first-person
   prose: no headings, bullets, bold, preamble or exclamation marks, and one
   or two scripture references. DeepSeek's default register is longer and
   listier than Claude's, which is why
   [`content/voice/system-prompt.md`](../content/voice/system-prompt.md)
   states the form rules bluntly and carries three worked examples.
2. **The crisis path.** For messages that suggest self-harm, abuse or danger
   the route must return *both* a gentle prayer *and*
   `showCrisisResources: true`, never an empty reply and never a bare
   refusal. The deterministic detector in `lib/prayer/crisis.ts` guarantees
   the flag and the fallback prayer whatever the model does; what needs
   checking is that the model itself still writes the prayer in the voice
   and sets `crisis: true`.

Both are covered by:

```bash
npm test                                   # everything below the network: contract, adapters,
                                           # route end to end with both providers, crisis path
DEEPSEEK_API_KEY=... npm run test:live     # the real model: voice + crisis path, prints each prayer
```

`npm run test:live` loads `.env.local`, runs against every provider whose key
is present, asserts the voice rules and the crisis flag, and prints every
prayer so it can be read as well as measured. It spends a few cents. The
unit suite re-tests the crisis path under DeepSeek with the same five inputs
the route was originally tuned with (`tests/unit/ai/route-providers.test.ts`),
including DeepSeek returning empty content, a prose refusal, a content-filter
stop and a 5xx.

## The no-logging guarantee

The person's text goes to the model and nowhere else. After the swap:

- **SDK debug output.** The `openai` SDK honours an `OPENAI_LOG` environment
  variable and at `debug` logs request options, including message bodies;
  `@anthropic-ai/sdk` does the same with `ANTHROPIC_LOG`. Both adapters set
  `logLevel: "off"` in code, which overrides the variable; a test sets
  `OPENAI_LOG=debug` / `ANTHROPIC_LOG=debug` and asserts nothing is written.
  The DeepSeek adapter also passes the key and base URL explicitly so the
  SDK's `OPENAI_API_KEY` / `OPENAI_BASE_URL` fallbacks are never consulted.
- **Error messages.** `AiError.message` is fixed text and `PrayerParseError`
  has a constant message; the route logs error *names* and statuses only
  (`lib/server/safeLog.ts`). A test throws a vendor error whose message
  contains the input and asserts it appears in no log line.
- **Sentry.** Not installed; there are no breadcrumbs to leak into.
- **Vercel logs.** Receive only the `safeLog` lines above.

One residual that is unchanged by the swap: the SDKs' own thrown errors keep
the vendor's response body on the error object. Nothing logs it, but anyone
adding `console.error(err)` in the route would print it, which is why the
handler logs `errorName(err)` and `statusOf(err)` and not the error.

## Cost

Per prayer on `deepseek-flash` (peak rates; off-peak is half): about 300
uncached input tokens at $0.30/M, about 1,300 cached system-prompt tokens at
$0.006/M, and about 200 output tokens at $1.20/M, so roughly **$0.0004 per
prayer**, or about $0.20/day at the default daily cap of 500. The Anthropic
fallback on Haiku 4.5 is about $0.002 per prayer. Set a spend alert in
whichever console is live; the daily cap in `PRAYER_DAILY_CAP` is the hard stop.

## Data residency (Faith Experience serves Nigeria)

`POST /api/prayer` carries free text about a person's religious beliefs and
often their health: sensitive personal data under section 30 of the Nigeria
Data Protection Act 2023. Neither vendor processes it in Nigeria. DeepSeek's
hosted API runs in China and Anthropic's in the US, so every prayer request is
a cross-border transfer under sections 41–43. That needs an adequate level of
protection at the recipient, or the person's informed consent to the transfer.
In practice that means a clear notice on the prayer box, and a check of the
vendor's data-processing terms. Anthropic publishes a DPA; confirm what
DeepSeek offers before relying on it.

The provider abstraction keeps a change of vendor cheap. Point the
user-facing path at another endpoint (a different `DEEPSEEK_BASE_URL`,
`AI_PROVIDER=anthropic`, or a new adapter for a host nearer Nigeria), then run
the re-tests above. Nothing outside `lib/ai/` needs to change. See "Privacy in
Nigeria" in the README for the rest of the picture.

## Adding a provider

1. Add `lib/ai/providers/<name>.ts` exporting a `Provider` (`name`, `models`,
   `complete`). Place `system` however the vendor wants it, normalise the
   response to `CompleteResult`, and map the vendor's errors to `AiError`
   with `kindForStatus`. Configure the client with retries off and logging off.
2. Register it in `providerFromEnv` in `lib/ai/index.ts` with its key variable.
3. Add it to the `vendors` list in `tests/unit/ai/contract.test.ts` and write
   a request-body test like `tests/unit/ai/deepseek.test.ts`.
4. Add its SDK to the `vendorSdkPatterns` in `eslint.config.mjs` and to the
   regex in `tests/unit/ai/no-vendor-imports.test.ts`.
5. Document its tier → model table above and run `npm run test:live`.
