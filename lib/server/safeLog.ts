/**
 * Logging for routes that must never record what a user typed. Only names,
 * statuses and counts go through here — never request bodies, never error
 * messages (which can echo input), never headers.
 */
export interface SafeFields {
  route: string;
  event: string;
  step?: string;
  status?: number;
  errorName?: string;
  count?: number;
  /** Name of an environment variable, for configuration errors. */
  variable?: string;
}

export function safeInfo(fields: SafeFields): void {
  console.log(JSON.stringify({ level: "info", ...fields }));
}

export function safeError(fields: SafeFields): void {
  console.error(JSON.stringify({ level: "error", ...fields }));
}

export function errorName(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

export function statusOf(err: unknown): number | undefined {
  const s = (err as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : undefined;
}
