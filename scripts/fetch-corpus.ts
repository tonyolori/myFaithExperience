#!/usr/bin/env tsx
/**
 * npm run corpus:fetch                    download every source that names one
 * npm run corpus:fetch -- --source <slug> one source
 * npm run corpus:fetch -- --force         replace files already there
 *
 * The corpus is not in git, so this rebuilds sources/ from the canonical
 * downloads the manifest records. Each adapter checks the file's own rights
 * statement against the manifest's licence and refuses a mismatch, and
 * nothing marked reference-only is ever fetched.
 */
import fs from "node:fs";
import path from "node:path";
import {
  checkCcelRights,
  checkGutenbergRights,
  cleanCcel,
  cleanGutenberg,
  extractVpl,
} from "@/lib/retrieval/corpus";
import { type ManifestSource, ingestable, loadManifest } from "@/lib/retrieval/manifest";
import { count, fail, flag, parseArgs, reportError, say, table, value } from "./lib/cli";

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
const USER_AGENT = "myfaithexperience-corpus-fetch/1.0 (one download per source, run by hand)";

async function download(url: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return res;
}

async function fetchSource(source: ManifestSource): Promise<string[]> {
  const spec = source.fetch!;
  const dir = path.resolve(root, "sources", source.path!);
  const ext = spec.adapter === "ebible-vpl" ? "txt" : "md";
  const file = path.join(dir, `${source.slug}.${ext}`);
  if (fs.existsSync(file) && !flag(args, "force")) {
    return [source.slug, "kept", path.relative(root, file), "already there (--force to replace)"];
  }

  const res = await download(spec.url);
  let text: string;
  let note = "";
  if (spec.adapter === "ebible-vpl") {
    const result = extractVpl(Buffer.from(await res.arrayBuffer()), source.licence);
    text = result.text;
    note = `${result.kept.toLocaleString("en-GB")} verses; dropped ${result.dropped.toLocaleString("en-GB")} lines from ${result.droppedBooks.length} books outside the 66`;
  } else {
    const raw = await res.text();
    if (spec.adapter === "gutenberg") {
      checkGutenbergRights(raw, source.licence);
      text = cleanGutenberg(raw);
    } else {
      checkCcelRights(raw, source.licence);
      text = cleanCcel(raw);
    }
    const headings = text.split("\n").filter((line) => line.startsWith("#")).length;
    note = `${count(headings, "heading")}, ${Math.round(text.length / 1024)} KB`;
  }

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, text);
  return [source.slug, "fetched", path.relative(root, file), note];
}

async function main(): Promise<void> {
  const manifest = loadManifest(root);
  const only = value(args, "source");
  let targets = ingestable(manifest).filter((source) => source.fetch);
  if (only) {
    targets = targets.filter((source) => source.slug === only);
    if (!targets.length) fail(`No fetchable source "${only}" in sources/manifest.json.`);
  }
  if (!targets.length) fail("No source in the manifest names a download.");

  say(`\nFetching ${count(targets.length, "source")}. Each is checked against its licence before it is written.\n`);
  const rows: string[][] = [];
  const failures: string[] = [];
  for (const source of targets) {
    try {
      rows.push(await fetchSource(source));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`${source.slug}: ${message}`);
      rows.push([source.slug, "REFUSED", "", message.slice(0, 80)]);
    }
  }
  say(table([["SOURCE", "RESULT", "FILE", "NOTE"], ...rows]));
  const withoutDownload = ingestable(manifest).filter((source) => !source.fetch).map((s) => s.slug);
  if (withoutDownload.length) {
    say(`\nNo download recorded (these already live in the repo or are added by hand): ${withoutDownload.join(", ")}.`);
  }
  if (failures.length) {
    say(`\n${failures.join("\n")}`);
    process.exit(1);
  }
  say("\nNext: npm run ingest -- --dry-run --all, then npm run ingest -- --all.");
}

main().catch(reportError);
