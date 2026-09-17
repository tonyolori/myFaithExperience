#!/usr/bin/env node
/**
 * The publishing gate: nothing reaches the site that a person has not read.
 *
 * Every .mdx under content/questions/ must carry `reviewed: true`, and any
 * other content file that carries a `reviewed` key must too. `npm run
 * authoring` writes `reviewed: false`, so a draft cannot be published by
 * forgetting about it — only by opening it, reading it and changing the line.
 *
 * Plain Node with no TypeScript runner on purpose: this runs inside
 * `npm run build`, including wherever the site is deployed from.
 */
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const root = process.cwd();
const contentDir = path.join(root, "content");
const alwaysReviewed = [path.join(contentDir, "questions")];

function mdxFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return mdxFiles(full);
      return entry.name.endsWith(".mdx") || entry.name.endsWith(".md") ? [full] : [];
    })
    .sort();
}

const problems = [];
for (const file of mdxFiles(contentDir)) {
  const { data } = matter(fs.readFileSync(file, "utf8"));
  const mustBeReviewed = alwaysReviewed.some((dir) => file.startsWith(`${dir}${path.sep}`));
  const hasKey = Object.hasOwn(data, "reviewed");
  if (!mustBeReviewed && !hasKey) continue;
  if (data.reviewed === true) continue;
  const relative = path.relative(root, file);
  problems.push(
    hasKey
      ? `  ${relative} — reviewed: ${JSON.stringify(data.reviewed)}`
      : `  ${relative} — no \`reviewed\` key`,
  );
}

if (problems.length) {
  process.stderr.write(
    `\nThis build would publish ${problems.length} file(s) nobody has read:\n\n${problems.join("\n")}\n\n` +
      "Read each one, check its citations against the passages it names, then set `reviewed: true`.\n" +
      "`npm run authoring -- review` lists them.\n\n",
  );
  process.exit(1);
}

process.stdout.write("Content check: every content file is reviewed.\n");
