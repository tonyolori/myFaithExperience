// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * The publishing gate, run the way `npm run build` runs it: as a process,
 * in a working directory, with its exit code as the answer.
 */
const script = path.resolve("scripts/check-reviewed.mjs");
const temporary: string[] = [];

function corpus(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "myfaithexperience-gate-"));
  temporary.push(root);
  for (const [name, body] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return root;
}

function run(cwd: string): { code: number; output: string } {
  try {
    return { code: 0, output: execFileSync(process.execPath, [script], { cwd, encoding: "utf8" }) };
  } catch (err) {
    const failure = err as { status: number; stderr: string; stdout: string };
    return { code: failure.status, output: `${failure.stdout}${failure.stderr}` };
  }
}

afterEach(() => {
  while (temporary.length) fs.rmSync(temporary.pop()!, { recursive: true, force: true });
});

describe("check-reviewed", () => {
  it("fails the build on a draft nobody has read", () => {
    const root = corpus({
      "content/questions/doubt.mdx": '---\ntitle: "Doubt"\nreviewed: false\n---\n\nbody\n',
    });
    const { code, output } = run(root);
    expect(code).toBe(1);
    expect(output).toContain("content/questions/doubt.mdx");
    expect(output).toContain("nobody has read");
  });

  it("fails on a question with no reviewed key at all", () => {
    const root = corpus({ "content/questions/doubt.mdx": '---\ntitle: "Doubt"\n---\n\nbody\n' });
    expect(run(root).code).toBe(1);
    expect(run(root).output).toContain("no `reviewed` key");
  });

  it("passes once the file is marked reviewed", () => {
    const root = corpus({
      "content/questions/doubt.mdx": '---\ntitle: "Doubt"\nreviewed: true\n---\n\nbody\n',
    });
    expect(run(root).code).toBe(0);
  });

  it("leaves hand-written content that never claims to be reviewed alone", () => {
    const root = corpus({
      "content/prayers/anxious.mdx": '---\ntitle: "A prayer for anxious nights"\n---\n\nLord.\n',
    });
    expect(run(root).code).toBe(0);
  });

  it("still fails for a hand-written file that does claim it", () => {
    const root = corpus({
      "content/prayers/anxious.mdx": '---\ntitle: "A prayer"\nreviewed: false\n---\n\nLord.\n',
    });
    expect(run(root).code).toBe(1);
  });

  it("passes when there is no content directory yet", () => {
    expect(run(corpus({ "package.json": "{}" })).code).toBe(0);
  });
});
