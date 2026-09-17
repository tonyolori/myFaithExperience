export type TurnstileVerifier = (
  token: string,
  ip: string | null,
) => Promise<boolean>;

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Verifies a Cloudflare Turnstile token. Without a secret every token is
 * rejected — the feature fails closed rather than open.
 */
export function createTurnstileVerifier(
  secret = process.env.TURNSTILE_SECRET_KEY,
): TurnstileVerifier {
  return async (token, ip) => {
    if (!secret || !token) return false;
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  };
}
