#!/usr/bin/env tsx
/**
 * Turns a PDF of sermon notes, or a training manual, into a note.
 *
 *   npm run notes:import -- path/to/notes.pdf
 *   npm run notes:import -- manual.pdf --kind manual --title "Finding Salaam training manual"
 *   npm run notes:import -- notes.pdf --dry-run        (prints the Markdown, writes nothing)
 *
 * The PDF is copied into content/notes/files/ (readers download it as it is)
 * and its text becomes content/notes/<slug>.md, which ingest reads. Headings
 * survive as headings, because they are where citations point.
 *
 * Read the result before ingesting it: the structure is rebuilt from where
 * text sits on the page, and a table or a two-column page can come out
 * jumbled. Then add keywords, so questions in those words find it.
 */
import fs from "node:fs";
import path from "node:path";
import { pagesToMarkdown, slugForNote } from "@/lib/content/importNote";
import { readPdf } from "./lib/pdf";
import { count, fail, flag, parseArgs, reportError, say, table, value } from "./lib/cli";

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
const NOTES_DIR = path.join(root, "content", "notes");
const FILES_DIR = path.join(NOTES_DIR, "files");

function yamlString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

async function main(): Promise<void> {
  const input = args.positionals[0];
  if (!input) fail('Give it a PDF: npm run notes:import -- "path/to/notes.pdf"');
  const source = path.resolve(root, input);
  if (!fs.existsSync(source)) fail(`Nothing at ${source}.`);
  if (path.extname(source).toLowerCase() !== ".pdf") {
    fail("Only PDFs are imported. For a Word document, save it as PDF first, or copy its text into a note by hand.");
  }
  const kind = value(args, "kind") ?? "sermon";
  if (kind !== "sermon" && kind !== "manual") fail('--kind is "sermon" (the default) or "manual".');

  const pdf = await readPdf(new Uint8Array(fs.readFileSync(source)));
  const result = pagesToMarkdown(pdf.pages);
  if (result.words < 20) {
    fail(
      `Only ${count(result.words, "word")} of text came out of ${path.basename(source)}. ` +
        "It is probably a scan (pictures of pages), which needs OCR before it can be read.",
    );
  }

  const title = value(args, "title") ?? pdf.title ?? path.basename(source, ".pdf");
  const slug = value(args, "slug") ?? slugForNote(title);
  const fileName = path.basename(source);

  const frontmatter = [
    "---",
    `title: ${yamlString(title)}`,
    `kind: ${kind}`,
    "# preacher: Name",
    "# date: YYYY-MM-DD",
    "# summary: One or two sentences for the card.",
    "# Words or phrases that should bring a question to this note (lower case; * matches any ending).",
    "keywords: []",
    `file: ${yamlString(fileName)}`,
    "---",
  ].join("\n");
  const note = `${frontmatter}\n\n${result.markdown}`;

  say("");
  say(
    table([
      ["pages", `${pdf.pages.length}${result.skippedPages.length ? ` (contents pages ${result.skippedPages.join(", ")} left out)` : ""}`],
      ["words", `${result.words}`],
      ["headings", `${result.headings.length}`],
    ]),
  );
  if (result.tablePages.length) {
    say(
      `\nTables on page${result.tablePages.length === 1 ? "" : "s"} ${result.tablePages.join(", ")}: ` +
        "their columns come out interleaved. Rewrite those parts by hand, as headings and short paragraphs.",
    );
  }
  say("");
  for (const heading of result.headings.slice(0, 60)) say(`  ${heading}`);
  if (result.headings.length > 60) say(`  …and ${result.headings.length - 60} more`);

  if (flag(args, "dry-run")) {
    say(`\n${note}`);
    say("Dry run: nothing was written.");
    return;
  }

  const target = path.join(NOTES_DIR, `${slug}.md`);
  if (fs.existsSync(target) && !flag(args, "force")) {
    fail(`${path.relative(root, target)} already exists. Pass --force to overwrite it, or --slug to write another.`);
  }
  fs.mkdirSync(FILES_DIR, { recursive: true });
  const copy = path.join(FILES_DIR, fileName);
  if (path.resolve(copy) !== source) fs.copyFileSync(source, copy);
  fs.writeFileSync(target, note);

  say(`\nWrote ${path.relative(root, target)}; readers download ${path.relative(root, copy)}.`);
  say("Next:");
  say("  1. Read it, and fix anything the layout scrambled (tables, columns).");
  say("  2. Fill in keywords (and preacher, date, summary if they apply).");
  say("  3. npm run ingest -- --source myfaithexperience-notes\n");
}

main().catch(reportError);
