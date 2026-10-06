import { safeError } from "./safeLog";

/**
 * Operational alert when the global daily prayer cap is hit. Logs (which
 * Vercel surfaces as an error) and, when ALERT_WEBHOOK_URL is set, posts a
 * Slack-compatible `{ text }` payload. Contains no user content.
 */
export async function dailyCapAlert(count: number): Promise<void> {
  safeError({ route: "/api/prayer", event: "daily_cap_hit", count });
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: `Faith Experience: /api/prayer hit its daily cap (${count} requests today). Further requests are being refused until midnight UTC.`,
      }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // The log line above is the fallback.
  }
}
