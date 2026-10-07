#!/usr/bin/env tsx
/**
 * npm run search -- "Is it okay to doubt God?"            what a draft would be written from
 * npm run search -- --scripture "I can't sleep for worry"  what the prayer route would offer
 * npm run search -- --check-themes [--text]                every passage in the situation map, read back
 *
 * Retrieval on its own, with no model call and no API key: the quickest way
 * to see whether a bad draft or a bad prayer started with bad passages.
 */
import { anonRpc, serviceClient, serviceRpc } from "@/lib/retrieval/db";
import { searchScripture } from "@/lib/retrieval/scripture";
import { retrieve, sourceIdForSlug } from "@/lib/authoring/retrieve";
import { NOTES_SOURCE_SLUG, getNotes } from "@/lib/content/notes";
import { formatRef } from "@/lib/retrieval/references";
import { THEME_MAP, planScripture } from "@/lib/retrieval/themes";
import { detectCrisis } from "@/lib/prayer/crisis";
import { loadEnv } from "./lib/env";
import { count, fail, flag, number, parseArgs, reportError, say, value, wrap } from "./lib/cli";

loadEnv();

const args = parseArgs(process.argv.slice(2));

async function main(): Promise<void> {
  if (flag(args, "check-themes")) return checkThemes();

  // `--scripture "text"` parses as a flag with a value; accept it either way.
  const text = (args.positionals.join(" ") || value(args, "scripture") || "").trim();
  if (!text) fail('Usage: npm run search -- "<question>"   or   npm run search -- --scripture "<situation>"');

  if (flag(args, "scripture")) {
    // Exactly the route's path: the same plan, the anon key, search_scripture().
    const crisis = detectCrisis(text).crisis;
    const plan = planScripture(text, { crisis });
    say(`\nReferences typed: ${plan.explicit.map(formatRef).join(", ") || "none"}`);
    say(`Situations recognised: ${plan.themes.join(", ")} (${plan.basis}${crisis ? ", crisis detected" : ""})`);
    say(`Looked up (all that leaves the server): ${plan.refs.map(formatRef).join("; ")}\n`);
    const passages = await searchScripture(text, { client: anonRpc(), cache: null, crisis });
    if (!passages.length) say("No passages. The prayer would be written with no references.\n");
    for (const p of passages) {
      say(`${p.ref}  (${p.matchedBy})`);
      say(wrap(`    ${p.text}`));
      say("");
    }
    return;
  }

  const { chunks, routes } = await retrieve(text, {
    client: serviceRpc(),
    limit: number(args, "limit", 8),
    notes: getNotes(),
    notesSourceId: await sourceIdForSlug(serviceClient(), NOTES_SOURCE_SLUG),
  });
  for (const route of routes) say(`\nKeywords send this to "${route.title}" (${route.matched.join(", ")}).`);
  say(`\n${count(chunks.length, "passage")} for: ${text}\n`);
  chunks.forEach((chunk, index) => {
    const ranks = [chunk.ranks.vector ? `vector #${chunk.ranks.vector}` : null, chunk.ranks.text ? `text #${chunk.ranks.text}` : null]
      .concat(chunk.keywords ? [`kept by keywords: ${chunk.keywords.join(", ")}`] : [])
      .filter(Boolean)
      .join(", ");
    say(`[S${index + 1}] ${chunk.sourceTitle}${chunk.ref ? ` — ${chunk.ref}` : ""}  (${chunk.licence}; ${ranks})`);
    say(wrap(`    ${chunk.text.replace(/\s+/g, " ").slice(0, 300)}${chunk.text.length > 300 ? "…" : ""}`));
    say("");
  });
}

/**
 * Looks up every reference in content/scripture/themes.json and prints it,
 * so the map can be proofread against the actual text, and fails if any
 * reference resolves to nothing in the corpus.
 */
async function checkThemes(): Promise<void> {
  const client = anonRpc();
  if (!client) fail("Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  const groups = [...THEME_MAP.themes, THEME_MAP.crisis, THEME_MAP.fallback];
  const missing: string[] = [];
  for (const theme of groups) {
    say(`\n## ${theme.label} (${theme.id})`);
    for (const reference of theme.references) {
      // A reference on its own is an explicit lookup; no situation can match it.
      const passages = await searchScripture(reference, { client, cache: null, map: { ...THEME_MAP, themes: [] } });
      if (!passages.length) {
        missing.push(`${theme.id}: ${reference}`);
        say(`  ${reference}: NOT FOUND`);
        continue;
      }
      const offered = passages.map((p) => p.ref).join(", ");
      say(`  ${reference}${offered === reference ? "" : `  (offered as ${offered})`}`);
      if (flag(args, "text")) say(wrap(`      ${passages.map((p) => p.text).join(" … ")}`));
    }
  }
  if (missing.length) fail(`${count(missing.length, "reference")} resolved to nothing:\n${missing.join("\n")}`);
  say(`\nEvery reference resolves (${count(groups.reduce((n, t) => n + t.references.length, 0), "reference")}).`);
}

main().catch(reportError);
