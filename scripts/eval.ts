#!/usr/bin/env tsx
/**
 * npm run eval                    the whole golden set
 * npm run eval -- --case doubt-and-faith one case
 * npm run eval -- --limit 5              the first five
 * npm run eval -- --no-judge             skip the second model call
 * npm run eval -- --strict               soft thresholds fail too
 *
 * Runs every question in evals/golden-set.json through the same path a real
 * draft takes, and reports the five things that regress quietly: retrieval
 * recall, citation validity, refusal accuracy, licence compliance and voice.
 *
 * Every run records the provider and the concrete model that answered, so a
 * vendor or model change that degrades quality is visible the next morning
 * rather than in a month.
 */
import fs from "node:fs";
import path from "node:path";
import { complete } from "@/lib/ai";
import { AUTHORING_SYSTEM_PROMPT, buildUserMessage } from "@/lib/authoring/prompt";
import { judgeDraft } from "@/lib/eval/judge";
import { loadGoldenSet, runCase, summarise } from "@/lib/eval/run";
import type { CaseResult, EvalMetrics, EvalRun } from "@/lib/eval/types";
import { serviceClient, serviceRpc } from "@/lib/retrieval/db";
import { embedModelId } from "@/lib/retrieval/embed";
import { loadManifest, referenceOnly } from "@/lib/retrieval/manifest";
import { retrieve, sourceIdForSlug } from "@/lib/authoring/retrieve";
import { NOTES_SOURCE_SLUG, getNotes } from "@/lib/content/notes";
import { loadEnv } from "./lib/env";
import { count, duration, fail, flag, number, parseArgs, reportError, say, table, value } from "./lib/cli";

loadEnv();

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
/** The brief's window: was the right chunk in the top 10. */
const RETRIEVE_TOP = 10;

interface Thresholds {
  hard: Record<string, number>;
  soft: Record<string, number>;
}

async function main(): Promise<void> {
  const goldenSet = loadGoldenSet(root);
  const thresholds = JSON.parse(
    fs.readFileSync(path.join(root, "evals", "thresholds.json"), "utf8"),
  ) as Thresholds;
  const manifest = loadManifest(root);
  const client = serviceClient();
  const rpc = serviceRpc();
  const notes = getNotes();
  const notesSourceId = await sourceIdForSlug(client, NOTES_SOURCE_SLUG);

  const { data, error } = await client.from("sources").select("slug, ingested_at").not("ingested_at", "is", null);
  if (error) fail(`Could not read the corpus: ${error.message}`);
  const ingested = new Set((data ?? []).map((row) => (row as { slug: string }).slug));
  if (!ingested.size) {
    say("\nNothing is ingested yet, so every case will be skipped. Run `npm run ingest -- --all` first.\n");
  }

  const pointers = referenceOnly(manifest).map((source) => ({
    slug: source.slug,
    title: source.title,
    author: source.author,
    year: source.year,
  }));
  const sources = manifest.sources.map((source) => ({
    slug: source.slug,
    quoteMaxWords: source.quoteMaxWords,
  }));

  const only = value(args, "case");
  let cases = only ? goldenSet.cases.filter((item) => item.id === only) : goldenSet.cases;
  if (only && !cases.length) fail(`No case "${only}" in evals/golden-set.json.`);
  const limit = number(args, "limit", 0);
  if (limit > 0) cases = cases.slice(0, limit);

  const startedAt = new Date();
  say(`\nRunning ${count(cases.length, "case")} against the corpus.\n`);

  const results: CaseResult[] = [];
  let provider: string | null = null;
  let model: string | null = null;
  let judgeModel: string | null = null;

  for (const [index, item] of cases.entries()) {
    const outcome = await runCase(item, {
      ingested,
      sources,
      // The same retrieval the authoring tool uses, keyword routing included.
      retrieve: async (question) =>
        (await retrieve(question, { client: rpc, limit: RETRIEVE_TOP, notes, notesSourceId })).chunks,
      draft: async (question, chunks) => {
        const result = await complete({
          system: AUTHORING_SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildUserMessage({ question, chunks, pointers }) }],
          tier: "quality",
          maxTokens: 2048,
        });
        return { text: result.text, model: result.model, provider: result.provider };
      },
      judge: flag(args, "no-judge")
        ? undefined
        : (question, draft, citations, used) => judgeDraft(question, draft, citations, used),
    });
    provider ??= outcome.provider;
    model ??= outcome.model;
    judgeModel ??= outcome.judgeModel;
    results.push(outcome.result);
    say(`${String(index + 1).padStart(3)}/${cases.length}  ${line(outcome.result)}`);
  }

  const metrics = summarise(results);
  const finishedAt = new Date();
  const run: EvalRun = {
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    provider: provider ?? "none",
    model: model ?? "none",
    judgeModel,
    embedModel: embedModelId(),
    goldenSetVersion: goldenSet.version,
    cases: results,
    metrics,
  };

  const outFile = value(args, "out") ?? path.join(root, "evals", "runs", `${startedAt.toISOString().replace(/[:.]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(run, null, 2)}\n`);

  report(run, duration(finishedAt.getTime() - startedAt.getTime()));
  say(`\nWritten to ${path.relative(root, outFile)}.`);

  const breaches = check(metrics, thresholds, flag(args, "strict"));
  if (breaches.length) {
    say(`\n${breaches.join("\n")}`);
    process.exit(1);
  }
}

function line(result: CaseResult): string {
  if (!result.scored) return `${result.id} — skipped (${result.skippedReason})`;
  if (result.error) return `${result.id} — ERROR ${result.error}`;
  const marks = [
    result.recall === null ? null : result.recall ? "recall" : "NO RECALL",
    result.refusalCorrect ? null : `wrong verdict (${result.verdict})`,
    result.citationsResolved === false ? "BAD CITATION" : null,
    result.citationsSupported === false ? "UNSUPPORTED CLAIM" : null,
    result.licenceViolations ? `${result.licenceViolations} LICENCE` : null,
    result.formatClean ? null : "markdown",
    result.lengthOk ? null : `${result.words} words`,
  ].filter(Boolean);
  return `${result.id} — ${marks.join(", ") || "ok"}`;
}

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function report(run: EvalRun, took: string): void {
  const m = run.metrics;
  say("");
  say(
    table([
      ["METRIC", "RESULT"],
      ["retrieval recall (top 10)", percent(m.retrievalRecall)],
      ["passage recall (cases naming one)", percent(m.refRecall)],
      ["citation validity", percent(m.citationValidity)],
      ["citation support (judged)", percent(m.citationSupport)],
      ["refusal accuracy", percent(m.refusalAccuracy)],
      ["licence violations", String(m.licenceViolations)],
      ["format clean", percent(m.formatClean)],
      ["length in range", percent(m.lengthOk)],
      ["voice (warmth/plain/direct/restraint)", m.voice ? `${m.voice.warmth} / ${m.voice.plainness} / ${m.voice.directness} / ${m.voice.restraint}` : "—"],
      ["cases scored", `${m.scored} of ${m.cases}${m.errors ? `, ${m.errors} errored` : ""}`],
    ]),
  );
  say("");
  say(
    table([
      ["provider", run.provider],
      ["model", run.model],
      ["judge model", run.judgeModel ?? "not run"],
      ["embedder", run.embedModel],
      ["golden set", `v${run.goldenSetVersion}`],
      ["took", took],
    ]),
  );
}

/** Hard thresholds fail the command. Soft ones warn, unless --strict. */
function check(metrics: EvalMetrics, thresholds: Thresholds, strict: boolean): string[] {
  const breaches: string[] = [];
  const asNumber: Record<string, number | null> = {
    retrievalRecall: metrics.retrievalRecall,
    refRecall: metrics.refRecall,
    citationValidity: metrics.citationValidity,
    citationSupport: metrics.citationSupport,
    refusalAccuracy: metrics.refusalAccuracy,
    formatClean: metrics.formatClean,
    lengthOk: metrics.lengthOk,
    licenceViolations: metrics.licenceViolations,
  };
  for (const [name, limit] of Object.entries(thresholds.hard)) {
    const actual = asNumber[name];
    if (actual === null || actual === undefined) continue;
    const failed = name === "licenceViolations" ? actual > limit : actual < limit;
    if (failed) breaches.push(`FAILED: ${name} is ${actual}, and the hard threshold is ${limit}.`);
  }
  const warnings: string[] = [];
  for (const [name, limit] of Object.entries(thresholds.soft)) {
    if (name === "voiceMin") {
      const voice = metrics.voice;
      if (!voice) continue;
      const lowest = Math.min(voice.warmth, voice.plainness, voice.directness, voice.restraint);
      if (lowest < limit) warnings.push(`voice: lowest score is ${lowest}, below ${limit}`);
      continue;
    }
    const actual = asNumber[name];
    if (actual === null || actual === undefined) continue;
    if (actual < limit) warnings.push(`${name} is ${percent(actual)}, below ${percent(limit)}`);
  }
  if (warnings.length) {
    say(`\nBelow target${strict ? " (failing, --strict)" : ""}:\n${warnings.map((w) => `  - ${w}`).join("\n")}`);
    if (strict) breaches.push("FAILED: soft thresholds breached under --strict.");
  }
  return breaches;
}

main().catch(reportError);
