#!/usr/bin/env tsx
/**
 * The authoring tool.
 *
 *   npm run authoring -- draft "Is it okay to doubt God?"
 *   npm run authoring -- ask   "Is it okay to doubt God?"    (writes nothing)
 *   npm run authoring -- review                              (what is unread)
 *
 *   npm run authoring -- inbox [--all]                       (questions sent from /ask)
 *   npm run authoring -- draft --request <id> ["reworded question"]
 *   npm run authoring -- dismiss <id>
 *
 * It retrieves, shows what it retrieved, drafts from that and nothing else,
 * and writes content/questions/<slug>.mdx with `reviewed: false`. The build
 * refuses to publish a file carrying that, so nothing reaches the site
 * without somebody reading it first.
 */
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { complete } from "@/lib/ai";
import {
  AUTHORING_SYSTEM_PROMPT,
  buildUserMessage,
  chunkHeading,
  citationKey,
  citationMap,
} from "@/lib/authoring/prompt";
import { parseDraft, renderMdx, reviewDraft, slugFor } from "@/lib/authoring/draft";
import { retrieve, sourceIdForSlug } from "@/lib/authoring/retrieve";
import { NOTES_SOURCE_SLUG, getNotes } from "@/lib/content/notes";
import { serviceClient, serviceRpc } from "@/lib/retrieval/db";
import { loadManifest, referenceOnly } from "@/lib/retrieval/manifest";
import type { RetrievedChunk } from "@/lib/retrieval/types";
import { loadEnv } from "./lib/env";
import { count, duration, fail, flag, number, parseArgs, reportError, say, table, value, wrap } from "./lib/cli";

loadEnv();

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
const QUESTIONS_DIR = path.join(root, "content", "questions");

async function main(): Promise<void> {
  switch (args.command) {
    case "draft":
      return drafting({ write: true });
    case "ask":
      return drafting({ write: false });
    case "review":
      return review();
    case "inbox":
      return inbox();
    case "dismiss":
      return dismiss();
    default:
      fail(
        'Usage:\n  npm run authoring -- draft "<question>"\n  npm run authoring -- ask "<question>"\n  npm run authoring -- review\n' +
          '  npm run authoring -- inbox [--all]\n  npm run authoring -- draft --request <id> ["reworded question"]\n  npm run authoring -- dismiss <id>',
      );
  }
}

async function drafting({ write }: { write: boolean }): Promise<void> {
  const requestId = value(args, "request");
  const request = requestId ? await findRequest(requestId) : null;
  const question = args.positionals.slice(1).join(" ").trim() || request?.question || "";
  if (!question) fail('Give it a question: npm run authoring -- draft "Is it okay to doubt God?"');
  if (request && !args.positionals.slice(1).length) {
    say(
      "\nDrafting from the sent question as its sender wrote it. Its wording is published with the answer:\n" +
        'if it carries anything personal, re-run with your own wording: draft --request <id> "reworded question".',
    );
  }

  const manifest = loadManifest(root);
  const limit = number(args, "limit", 8);
  const started = Date.now();

  say(`\nRetrieving for: ${question}`);
  const { chunks, routes } = await retrieve(question, {
    client: serviceRpc(),
    limit,
    notes: getNotes(),
    notesSourceId: await sourceIdForSlug(serviceClient(), NOTES_SOURCE_SLUG),
  });
  for (const route of routes) say(`Keywords send this to "${route.title}" (${route.matched.join(", ")}).`);
  showRetrieved(chunks);
  if (!chunks.length) {
    say("Nothing was retrieved. The draft will say so, which is the correct answer.\n");
  }

  const citations = citationMap(chunks);
  const pointers = referenceOnly(manifest).map((source) => ({
    slug: source.slug,
    title: source.title,
    author: source.author,
    year: source.year,
  }));

  say("Drafting…\n");
  const completion = await complete({
    // Stable prefix: the voice guide, the rules and the worked examples.
    system: AUTHORING_SYSTEM_PROMPT,
    // Variable: the books that may be pointed at, the passages, the question.
    messages: [{ role: "user", content: buildUserMessage({ question, chunks, pointers }) }],
    tier: "quality",
    maxTokens: 2048,
  });

  const draft = parseDraft(completion.text);
  const result = reviewDraft(
    draft,
    chunks,
    citations,
    manifest.sources.map((source) => ({ slug: source.slug, quoteMaxWords: source.quoteMaxWords })),
  );

  say(wrap(draft.answer));
  say("");
  say(
    table([
      ["verdict", draft.verdict],
      ["words", `${result.words}`],
      ["citations", result.citations.used.join(", ") || "none"],
      ["sources cited", result.sources.join(", ") || "none"],
      ["provider / model", `${completion.provider} / ${completion.model}`],
      ["tokens", `${completion.usage.inputTokens} in, ${completion.usage.outputTokens} out`],
      ["took", duration(Date.now() - started)],
    ]),
  );

  if (!result.citations.valid) say(`\nCitation problem: this draft ${result.citations.reason}.`);
  for (const violation of result.licence) say(`\nLicence problem (${violation.kind}): ${violation.detail}`);
  for (const line of result.locations) say(`\nUngrounded detail: further reading gives a chapter or page nobody supplied: "${line}"`);

  if (!write) {
    say("\nNothing written (`ask`).");
    if (!result.valid) process.exit(1);
    return;
  }

  const slug = value(args, "slug") ?? slugFor(question);
  const file = path.join(QUESTIONS_DIR, `${slug}.mdx`);
  if (fs.existsSync(file) && !flag(args, "force")) {
    fail(`${path.relative(root, file)} already exists. Pass --force to overwrite it, or --slug to write another.`);
  }
  fs.mkdirSync(QUESTIONS_DIR, { recursive: true });
  fs.writeFileSync(
    file,
    renderMdx({
      question,
      result,
      citations,
      provider: completion.provider,
      model: completion.model,
      draftedAt: new Date(),
    }),
  );
  say(`\nWrote ${path.relative(root, file)} (reviewed: false).`);
  if (!result.valid) {
    say("It carries a warning banner and the build will refuse it until both are fixed.");
    if (request) say(`The sent question stays open in the inbox until a valid draft is written.`);
    process.exit(1);
  }
  if (request) {
    await closeRequest(request.id, { status: "answered", answered_slug: slug });
    say(`Marked the sent question ${request.id.slice(0, 8)} answered by ${slug}.`);
  }
}

interface QuestionRequestRow {
  id: string;
  created_at: string;
  question: string;
  crisis: boolean;
  status: "new" | "answered" | "dismissed";
  answered_slug: string | null;
}

/**
 * Questions sent from /ask. They are read here, with the service role, and
 * nowhere else: the site can add to the table but not read it.
 */
async function inbox(): Promise<void> {
  let query = serviceClient()
    .from("question_requests")
    .select("id, created_at, question, crisis, status, answered_slug")
    .order("created_at", { ascending: false })
    .limit(500);
  if (!flag(args, "all")) query = query.eq("status", "new");
  const { data, error } = await query;
  if (error) fail(`Reading the inbox failed: ${error.message}`);
  const rows = (data ?? []) as QuestionRequestRow[];
  say("");
  if (!rows.length) {
    say(flag(args, "all") ? "No questions have been sent yet.\n" : "Nothing waiting. `--all` shows answered and dismissed ones too.\n");
    return;
  }
  // Crisis-flagged questions first: the sender saw the support lines, but
  // they are the ones to read today.
  rows.sort((a, b) => Number(b.crisis) - Number(a.crisis));
  for (const row of rows) {
    const marks = [
      row.created_at.slice(0, 10),
      row.crisis ? "CRISIS LANGUAGE" : null,
      row.status !== "new" ? `${row.status}${row.answered_slug ? ` → ${row.answered_slug}` : ""}` : null,
    ].filter(Boolean);
    say(`${row.id.slice(0, 8)}  ${marks.join("  ")}`);
    say(wrap(`    ${row.question}`));
    say("");
  }
  say(`${count(rows.length, "question")}. Answer one with  npm run authoring -- draft --request <id>`);
  say("or set it aside with  npm run authoring -- dismiss <id>\n");
}

async function dismiss(): Promise<void> {
  const id = args.positionals[1];
  if (!id) fail("Which one? npm run authoring -- dismiss <id>   (ids are listed by `inbox`)");
  const request = await findRequest(id);
  await closeRequest(request.id, { status: "dismissed", answered_slug: null });
  say(`\nDismissed ${request.id.slice(0, 8)}.\n`);
}

/** A sent question by the first characters of its id, as `inbox` prints them. */
async function findRequest(prefix: string): Promise<QuestionRequestRow> {
  const { data, error } = await serviceClient()
    .from("question_requests")
    .select("id, created_at, question, crisis, status, answered_slug")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) fail(`Reading the inbox failed: ${error.message}`);
  const matches = ((data ?? []) as QuestionRequestRow[]).filter((row) => row.id.startsWith(prefix.toLowerCase()));
  if (!matches.length) fail(`No sent question has an id starting ${prefix}. \`npm run authoring -- inbox --all\` lists them.`);
  if (matches.length > 1) fail(`More than one sent question starts ${prefix}. Give more of the id.`);
  return matches[0];
}

async function closeRequest(id: string, change: { status: "answered" | "dismissed"; answered_slug: string | null }) {
  const { error } = await serviceClient()
    .from("question_requests")
    .update({ ...change, closed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) fail(`Updating the sent question failed: ${error.message}`);
}

/**
 * The retrieved passages, before anything is generated. This is the part that
 * makes the tool trustworthy: you see what it is working from, and whether
 * the answer could possibly be in there, before a word is written.
 */
function showRetrieved(chunks: RetrievedChunk[]): void {
  if (!chunks.length) return;
  say(`\n${count(chunks.length, "passage")} retrieved:\n`);
  chunks.forEach((chunk, index) => {
    const marks = [chunk.matchedBy, chunk.licence, chunk.keywords ? `kept by keywords: ${chunk.keywords.join(", ")}` : null]
      .filter(Boolean)
      .join(", ");
    say(`[${citationKey(index)}] ${chunkHeading(chunk)}  (${marks})`);
    say(wrap(`    ${chunk.text.replace(/\s+/g, " ").slice(0, 360)}${chunk.text.length > 360 ? "…" : ""}`));
    say("");
  });
}

function review(): void {
  if (!fs.existsSync(QUESTIONS_DIR)) {
    say("\nNo drafts yet: content/questions/ does not exist.\n");
    return;
  }
  const rows = fs
    .readdirSync(QUESTIONS_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => {
      const { data } = matter(fs.readFileSync(path.join(QUESTIONS_DIR, file), "utf8"));
      return {
        file,
        reviewed: data.reviewed === true,
        title: String(data.title ?? ""),
        draftedAt: String(data.draftedAt ?? ""),
        model: String(data.model ?? ""),
      };
    });
  const unread = rows.filter((row) => !row.reviewed);
  say("");
  if (!rows.length) {
    say("No drafts yet. `npm run authoring -- draft \"<question>\"` writes the first one.\n");
    return;
  }
  if (!unread.length) {
    say(`Nothing waiting: all ${count(rows.length, "question")} are marked reviewed.\n`);
    return;
  }
  say(
    table([
      ["FILE", "DRAFTED", "MODEL", "TITLE"],
      ...unread.map((row) => [row.file, row.draftedAt.slice(0, 10), row.model, row.title]),
    ]),
  );
  say(`\n${count(unread.length, "draft")} waiting to be read, of ${count(rows.length, "file")}.`);
  say("The build refuses to publish any of them until `reviewed: true`.\n");
}

main().catch(reportError);
