import fs from "node:fs";
import path from "node:path";
import type { RetrievedChunk } from "@/lib/retrieval/types";

/**
 * The authoring prompt.
 *
 * Order is a cost decision as much as a quality one. DeepSeek's context cache
 * is prefix-based and automatic, and a cache hit costs about a fiftieth of a
 * miss, so everything stable — the voice guide, the rules, the worked
 * examples — goes in the system prompt, byte for byte the same on every
 * request, and everything variable goes in the user message: the books that
 * may be pointed at, then the retrieved passages, then the question last.
 *
 * This is a different file from content/voice/system-prompt.md, which is the
 * prayer prompt. That one asks for a 60–120 word prayer as a JSON object;
 * reusing it here would put "return only a JSON object" in front of every
 * draft. The two share a voice by hand, and both are cache prefixes.
 */

const PROMPT_PATH = path.join(process.cwd(), "content", "voice", "authoring-prompt.md");

export function loadAuthoringPrompt(): string {
  return fs.readFileSync(PROMPT_PATH, "utf8").replace(/<!--[\s\S]*?-->/g, "").trim();
}

export const AUTHORING_SYSTEM_PROMPT = loadAuthoringPrompt();

/** In-copyright books: a title to point at, never a passage. */
export interface PointerSource {
  slug: string;
  title: string;
  author: string | null;
  year: number | null;
}

export interface PromptContext {
  question: string;
  chunks: RetrievedChunk[];
  pointers?: PointerSource[];
}

/** `[S1]`, `[S2]`. The label a citation is written with. */
export function citationKey(index: number): string {
  return `S${index + 1}`;
}

/** Label → the chunk it stands for. Citations are resolved through this, never from the model. */
export function citationMap(chunks: RetrievedChunk[]): Map<string, RetrievedChunk> {
  return new Map(chunks.map((chunk, index) => [citationKey(index), chunk]));
}

/** "The Practice of the Presence of God — Brother Lawrence — Letter 4" */
export function chunkHeading(chunk: RetrievedChunk): string {
  return [chunk.sourceTitle, chunk.sourceAuthor, chunk.ref ?? chunk.chapter ?? chunk.section]
    .filter(Boolean)
    .join(" — ");
}

export function formatPassages(chunks: RetrievedChunk[]): string {
  return chunks
    .map((chunk, index) => `[${citationKey(index)}] ${chunkHeading(chunk)}\n${chunk.text}`)
    .join("\n\n");
}

export function formatPointers(pointers: PointerSource[]): string {
  return pointers
    .map((p) => `- ${[p.author, p.title].filter(Boolean).join(", ")}${p.year ? ` (${p.year})` : ""}`)
    .join("\n");
}

/**
 * The variable half of the request. The question goes last, after everything
 * it has to be answered from, so the cacheable prefix is as long as possible
 * and so the model reads the sources before the question.
 */
export function buildUserMessage(context: PromptContext): string {
  const parts: string[] = [];
  const pointers = context.pointers ?? [];
  if (pointers.length) {
    parts.push(
      `Books you may point at in further reading. No text from these is available and none will be: name them, say where in them the question is worked through, and quote nothing.\n\n${formatPointers(pointers)}`,
    );
  }
  parts.push(
    context.chunks.length
      ? `Passages from Faith Experience's library. Everything you assert must come from these.\n\n${formatPassages(context.chunks)}`
      : "No passages were retrieved for this question. Faith Experience's library does not cover it.",
  );
  parts.push(`Question:\n\n<question>\n${context.question}\n</question>`);
  return parts.join("\n\n---\n\n");
}
