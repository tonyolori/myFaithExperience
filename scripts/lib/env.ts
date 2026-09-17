import fs from "node:fs";
import path from "node:path";

/**
 * Reads .env.local (then .env) into process.env for the CLIs.
 *
 * Next.js does this for the app; a tsx script gets nothing. Node's
 * --env-file-if-exists would do it too, but it prints a warning for every
 * missing file, twice, on a tool that is run several times a day.
 *
 * Values already in the environment win, so `DEEPSEEK_API_KEY=... npm run
 * authoring` behaves the way anyone would expect.
 */
export function loadEnv(root = process.cwd(), files = [".env.local", ".env"]): void {
  for (const file of files) {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(root, file), "utf8");
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1];
      if (key in process.env) continue;
      let value = match[2].trim();
      if (/^(['"])[\s\S]*\1$/.test(value) && value.length > 1) value = value.slice(1, -1);
      else value = value.replace(/\s+#.*$/, "").trim();
      process.env[key] = value;
    }
  }
}
