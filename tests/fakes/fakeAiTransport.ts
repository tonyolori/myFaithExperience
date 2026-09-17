/**
 * A fake `fetch` for the AI adapters. Records every request the SDK builds
 * (URL, method, headers, parsed JSON body) and answers with whatever the
 * responder returns. Return `"hang"` to never answer: the SDK's own timeout
 * then aborts the request, which is how the timeout path is exercised.
 */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export type Responder = (req: RecordedRequest, attempt: number) => Response | "hang";

export interface FakeTransport {
  fetch: typeof fetch;
  calls: RecordedRequest[];
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function fakeTransport(respond: Responder): FakeTransport {
  const calls: RecordedRequest[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers ?? {}).forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const req: RecordedRequest = { url, method: init?.method ?? "GET", headers, body };
    calls.push(req);
    const res = respond(req, calls.length);
    if (res !== "hang") return res;
    return new Promise<Response>((_, reject) => {
      const signal = init?.signal;
      const abort = () => reject(new DOMException("The operation was aborted.", "AbortError"));
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
    });
  };
  return { fetch: fetchImpl as typeof fetch, calls };
}

/** A well-formed OpenAI-style chat completion, as DeepSeek returns it. */
export function deepseekCompletion(
  text: string | null,
  extra: { model?: string; finish_reason?: string; usage?: Record<string, number> } = {},
) {
  return {
    id: "chatcmpl-test",
    object: "chat.completion",
    created: 1_700_000_000,
    model: extra.model ?? "deepseek-flash",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: text },
        finish_reason: extra.finish_reason ?? "stop",
      },
    ],
    usage: extra.usage ?? {
      prompt_tokens: 120,
      completion_tokens: 40,
      total_tokens: 160,
      prompt_cache_hit_tokens: 100,
      prompt_cache_miss_tokens: 20,
    },
  };
}

/** A well-formed Anthropic Messages response. */
export function anthropicMessage(
  text: string | null,
  extra: { model?: string; stop_reason?: string; usage?: Record<string, number | null> } = {},
) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: extra.model ?? "claude-haiku-4-5",
    content: text === null ? [] : [{ type: "text", text }],
    stop_reason: extra.stop_reason ?? "end_turn",
    stop_sequence: null,
    usage: extra.usage ?? {
      input_tokens: 20,
      output_tokens: 40,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 100,
    },
  };
}
