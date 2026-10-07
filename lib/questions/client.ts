import type { QuestionInput } from "./handler";

/** Sends a question from /ask; resolves to an error message, or null on success. */
export async function sendQuestion(input: QuestionInput): Promise<string | null> {
  try {
    const res = await fetch("/api/questions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? "We couldn't send your question just now. Please try again in a moment.";
  } catch {
    return "We couldn't reach the server. Check your connection and try again.";
  }
}
