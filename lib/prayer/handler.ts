import { z } from "zod";
import { detectCrisis } from "./crisis";
import { FALLBACK_PRAYER, type PrayerGenerator } from "./generate";
import { AiConfigError } from "@/lib/ai/types";
import type { PrayerLimits } from "@/lib/server/ratelimit";
import { secondsUntilUtcMidnight } from "@/lib/server/ratelimit";
import { errorName, safeError, statusOf } from "@/lib/server/safeLog";
import type { TurnstileVerifier } from "@/lib/server/turnstile";

export const MAX_INPUT_CHARS = 1000;

export const PrayerRequest = z.object({
  text: z.string().trim().min(1).max(MAX_INPUT_CHARS),
  turnstileToken: z.string().min(1),
  /** Guest id (UUID) for rate limiting; signed-in users send a bearer token instead. */
  clientId: z.string().uuid().optional(),
});

export interface PrayerResponse {
  prayer: string;
  references: string[];
  showCrisisResources: boolean;
}

export interface PrayerDeps {
  verifyTurnstile: TurnstileVerifier;
  /** null = not configured; the route then refuses (fails closed). */
  limits: PrayerLimits | null;
  generate: PrayerGenerator;
  /** Resolve a bearer token to a user id, or null. */
  resolveUser: (bearer: string | null) => Promise<string | null>;
  alert: (count: number) => Promise<void>;
  now?: () => number;
}

export const MESSAGES = {
  badRequest: "Please write a few words about what you're going through (up to 1,000 characters).",
  turnstile: "We couldn't confirm you're a person just now. Please try again.",
  rateLimited: "You've asked for a few prayers in the last hour. Come back a little later.",
  dailyCap: "A lot of people have asked for prayers today and we've reached today's limit. Please try again tomorrow.",
  unavailable: "Personal prayers aren't available right now. Please try again later.",
  failed: "We couldn't write a prayer just now. Please try again in a moment.",
} as const;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function clientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || null;
  return req.headers.get("x-real-ip");
}

function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1] : null;
}

/**
 * POST /api/prayer. The body is read, validated, sent to the model, and
 * dropped. It is never logged, never stored, and never part of an error
 * report — the catch block below records the step and error name only.
 */
export function createPrayerHandler(deps: PrayerDeps) {
  const now = deps.now ?? Date.now;
  return async function POST(req: Request): Promise<Response> {
    let step = "parse";
    try {
      const raw = await req.json().catch(() => null);
      const parsed = PrayerRequest.safeParse(raw);
      if (!parsed.success) return json(400, { error: MESSAGES.badRequest });
      const { text, turnstileToken, clientId } = parsed.data;
      const ip = clientIp(req);

      step = "turnstile";
      if (!(await deps.verifyTurnstile(turnstileToken, ip))) {
        return json(403, { error: MESSAGES.turnstile });
      }

      step = "limits";
      if (!deps.limits) {
        safeError({ route: "/api/prayer", event: "limits_unconfigured", step });
        return json(503, { error: MESSAGES.unavailable });
      }
      const userId = await deps.resolveUser(bearer(req));
      const clientKey = userId
        ? `user:${userId}`
        : clientId
          ? `guest:${clientId}`
          : `ip:${ip ?? "unknown"}`;
      const [byClient, byIp] = await Promise.all([
        deps.limits.perClient(clientKey),
        deps.limits.perIp(ip ?? "unknown"),
      ]);
      if (!byClient.success || !byIp.success) {
        const reset = Math.max(byClient.reset, byIp.reset);
        const retry = Math.max(1, Math.ceil((reset - now()) / 1000));
        return json(429, { error: MESSAGES.rateLimited }, { "retry-after": String(retry) });
      }
      const daily = await deps.limits.daily();
      if (!daily.allowed) {
        if (daily.crossed) void deps.alert(daily.count).catch(() => {});
        return json(
          503,
          { error: MESSAGES.dailyCap },
          { "retry-after": String(secondsUntilUtcMidnight(new Date(now()))) },
        );
      }

      step = "generate";
      const local = detectCrisis(text);
      let generated;
      try {
        generated = await deps.generate(text);
      } catch (err) {
        if (err instanceof AiConfigError) {
          // Missing AI_PROVIDER key: name the variable (never anything else).
          safeError({
            route: "/api/prayer",
            event: "ai_unconfigured",
            step,
            errorName: err.name,
            variable: err.variable,
          });
        } else {
          safeError({
            route: "/api/prayer",
            event: "generate_failed",
            step,
            errorName: errorName(err),
            status: statusOf(err),
          });
        }
        // Someone in distress must never get an empty answer.
        if (!local.crisis) {
          return err instanceof AiConfigError
            ? json(503, { error: MESSAGES.unavailable })
            : json(502, { error: MESSAGES.failed });
        }
        generated = FALLBACK_PRAYER;
      }

      const body: PrayerResponse = {
        prayer: generated.prayer,
        references: generated.references,
        showCrisisResources: local.crisis || generated.crisis,
      };
      return json(200, body);
    } catch (err) {
      safeError({
        route: "/api/prayer",
        event: "failed",
        step,
        errorName: errorName(err),
        status: statusOf(err),
      });
      return json(502, { error: MESSAGES.failed });
    }
  };
}
