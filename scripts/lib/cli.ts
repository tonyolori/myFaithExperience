/**
 * Shared plumbing for the three local CLIs (ingest, authoring, eval).
 *
 * They run on a laptop and in CI, never in the request path, so the rules
 * here are the ones that matter for a tool you run at 11pm: say what you are
 * about to do, fail with a sentence that names the fix, and never write
 * anything on the way out of an error.
 */

export interface Args {
  /** First non-flag argument: `draft`, `review`, `ask`, or a path. */
  command: string | null;
  positionals: string[];
  flags: Map<string, string | true>;
}

export function parseArgs(argv: string[]): Args {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split("=", 2);
    if (inline !== undefined) {
      flags.set(name, inline);
      continue;
    }
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags.set(name, next);
      i++;
    } else {
      flags.set(name, true);
    }
  }
  return { command: positionals[0] ?? null, positionals, flags };
}

export function flag(args: Args, name: string): boolean {
  return args.flags.get(name) === true || typeof args.flags.get(name) === "string";
}

export function value(args: Args, name: string): string | null {
  const found = args.flags.get(name);
  return typeof found === "string" ? found : null;
}

export function number(args: Args, name: string, fallback: number): number {
  const raw = value(args, name);
  if (raw === null) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) fail(`--${name} needs a number, got "${raw}".`);
  return parsed;
}

export function fail(message: string): never {
  process.stderr.write(`\n${message}\n\n`);
  process.exit(1);
}

/** Prints the message an error carries, never a stack, never the input. */
export function reportError(err: unknown): never {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`\n${message}\n\n`);
  if (process.env.MYFAITHEXPERIENCE_DEBUG && err instanceof Error && err.stack) {
    process.stderr.write(`${err.stack}\n\n`);
  }
  process.exit(1);
}

export function say(line = ""): void {
  process.stdout.write(`${line}\n`);
}

export function duration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  return `${minutes}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? singular : plural}`;
}

/** A left-aligned table. Columns are padded to the widest cell. */
export function table(rows: string[][]): string {
  if (!rows.length) return "";
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => (row[i] ?? "").length)));
  return rows
    .map((row) => row.map((cell, i) => (cell ?? "").padEnd(i === row.length - 1 ? 0 : widths[i])).join("  ").trimEnd())
    .join("\n");
}

/** Wraps prose to the terminal width, for reading drafts in a shell. */
export function wrap(text: string, width = 78): string {
  return text
    .split("\n")
    .map((line) => {
      if (line.length <= width) return line;
      const out: string[] = [];
      let current = "";
      for (const word of line.split(" ")) {
        if (current && `${current} ${word}`.length > width) {
          out.push(current);
          current = word;
        } else {
          current = current ? `${current} ${word}` : word;
        }
      }
      if (current) out.push(current);
      return out.join("\n");
    })
    .join("\n");
}
