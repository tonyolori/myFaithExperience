#!/usr/bin/env tsx
/**
 * npm run ingest -- <path>            ingest the source that owns <path>
 * npm run ingest -- --source <slug>   ingest one source by slug
 * npm run ingest -- --all             ingest everything in the manifest
 * npm run ingest -- --all --reembed   recompute every vector (after a model change)
 * npm run ingest -- --dry-run <path>  chunk and report, write nothing
 * npm run ingest -- --list            what the manifest holds
 *
 * Nothing is ingested unless sources/manifest.json describes it, and nothing
 * marked reference-only is ingested at all.
 */
import path from "node:path";
import { loadEnv } from "./lib/env";
import { getEmbedder } from "@/lib/retrieval/embed";
import { serviceClient } from "@/lib/retrieval/db";
import {
  type IngestSummary,
  buildDrafts,
  ingestSource,
  readSourceText,
  sourceFiles,
  upsertPointerSource,
} from "@/lib/retrieval/ingest";
import {
  type Manifest,
  type ManifestSource,
  ingestable,
  loadManifest,
  referenceOnly,
  sourceForPath,
} from "@/lib/retrieval/manifest";
import { count, duration, fail, flag, parseArgs, reportError, say, table, value } from "./lib/cli";

loadEnv();

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();

async function main(): Promise<void> {
  const manifest = loadManifest(root);

  if (flag(args, "list")) {
    listManifest(manifest);
    return;
  }

  const targets = resolveTargets(manifest);
  if (!targets.length) fail("Nothing to ingest. Try --all, --source <slug>, or a path under sources/.");

  if (flag(args, "dry-run")) {
    dryRun(targets);
    return;
  }

  const client = serviceClient();
  say(`Loading the embedder. The first run downloads the model into .models/.`);
  const embedder = await getEmbedder();
  say(`Embedding with ${embedder.model} (${embedder.dim} dimensions).\n`);

  // In-copyright books are recorded as titles so "further reading" can point
  // at them. They get no text and no chunks.
  const pointers = referenceOnly(manifest);
  for (const source of pointers) await upsertPointerSource(source, client);
  if (pointers.length) say(`${count(pointers.length, "reference-only title")} recorded as pointers.\n`);

  const summaries: IngestSummary[] = [];
  for (const source of targets) {
    summaries.push(
      await ingestSource(source, { client, embedder, log: (line) => say(line) }, {
        root,
        reembed: flag(args, "reembed"),
      }),
    );
    say("");
  }
  report(summaries);
}

function resolveTargets(manifest: Manifest): ManifestSource[] {
  if (flag(args, "all")) return ingestable(manifest);

  const slug = value(args, "source");
  if (slug) {
    const source = manifest.sources.find((s) => s.slug === slug);
    if (!source) {
      fail(`No source "${slug}" in sources/manifest.json. Known: ${manifest.sources.map((s) => s.slug).join(", ")}.`);
    }
    if (source.licence === "reference-only") {
      fail(`${slug} is reference-only: an in-copyright book that is never ingested. It is listed so that "further reading" can name it.`);
    }
    return [source];
  }

  const target = args.positionals[0];
  if (!target) return [];
  const source = sourceForPath(manifest, target, root);
  if (!source) {
    fail(
      `${path.resolve(root, target)} is not described in sources/manifest.json, so it will not be ingested.\n` +
        `Add an entry with its licence tier first. Nothing gets into the corpus without one.`,
    );
  }
  if (source.licence === "reference-only") {
    fail(`${source.slug} is reference-only and is never ingested. Remove the file: in-copyright books are titles here, not text.`);
  }
  return [source];
}

function dryRun(targets: ManifestSource[]): void {
  for (const source of targets) {
    const files = sourceFiles(source, root);
    const { drafts, skippedLines } = buildDrafts(source, readSourceText(files));
    const tokens = drafts.reduce((sum, d) => sum + d.tokenCount, 0);
    say(`\n${source.slug} — ${source.title}`);
    say(`  ${count(files.length, "file")}, ${count(drafts.length, "chunk")}, ${count(tokens, "token")}`);
    if (skippedLines) say(`  ${count(skippedLines, "line")} were not verses and were skipped`);
    const longest = [...drafts].sort((a, b) => b.tokenCount - a.tokenCount)[0];
    if (longest) say(`  longest chunk: ${longest.tokenCount} tokens (${longest.ref ?? longest.chapter ?? "no heading"})`);
    const first = drafts[0];
    if (first) say(`  first chunk: ${JSON.stringify(first.text.slice(0, 120))}…`);
  }
  say("\nDry run: nothing was written.");
}

function listManifest(manifest: Manifest): void {
  say("");
  say(
    table([
      ["SLUG", "LICENCE", "SCRIPTURE", "TITLE"],
      ...manifest.sources.map((s) => [s.slug, s.licence, s.isScripture ? "yes" : "", s.title]),
    ]),
  );
  say(
    `\n${count(ingestable(manifest).length, "source")} to ingest, ` +
      `${count(referenceOnly(manifest).length, "in-copyright title")} for pointer citations only.`,
  );
}

function report(summaries: IngestSummary[]): void {
  say(
    table([
      ["SOURCE", "CHUNKS", "TOKENS", "EMBEDDED", "REUSED", "DELETED", "TIME"],
      ...summaries.map((s) => [
        s.slug,
        String(s.chunks),
        s.tokens.toLocaleString("en-GB"),
        String(s.embedded),
        String(s.reused),
        String(s.deleted),
        duration(s.ms),
      ]),
    ]),
  );
  const skipped = summaries.reduce((sum, s) => sum + s.skippedLines, 0);
  if (skipped) say(`\n${count(skipped, "line")} in verse files were not verses and were skipped.`);
  say(`\nDone in ${duration(summaries.reduce((sum, s) => sum + s.ms, 0))}.`);
}

main().catch(reportError);
