import type { FeedbackInput } from "./handler";

/** Posts feedback; resolves to an error message, or null on success. */
export async function sendFeedback(input: FeedbackInput): Promise<string | null> {
  try {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? "We couldn't send your feedback just now. Please try again in a moment.";
  } catch {
    return "We couldn't reach the server. Check your connection and try again.";
  }
}
