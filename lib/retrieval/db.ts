import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Database access for retrieval.
 *
 * Two doors, deliberately different sizes:
 *
 * - `serviceClient()` is the local CLIs (ingest, authoring, eval). It uses the
 *   service-role key, so it bypasses RLS and can read and write the whole
 *   corpus. It only ever runs on a laptop or in CI.
 * - `anonClient()` is the website. The anon key can read nothing in `sources`
 *   or `chunks`; the one thing it can do is call `search_scripture()`, which
 *   returns public-domain scripture and nothing else. This is why the web app
 *   still has no service-role key.
 */

export class RetrievalConfigError extends Error {
  readonly variable: string;
  constructor(message: string, variable: string) {
    super(message);
    this.name = "RetrievalConfigError";
    this.variable = variable;
  }
}

type Env = Record<string, string | undefined>;

function projectUrl(env: Env): string {
  return env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "";
}

/** Minimal shape the search functions need, so tests can pass a fake. */
export interface RpcResult<T> {
  data: T | null;
  error: { message: string } | null;
}

export interface RpcClient {
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult<T>>;
}

let service: SupabaseClient | null = null;
let anon: SupabaseClient | null = null;

/**
 * Service-role access for the CLIs. Throws rather than falling back: a
 * half-configured ingest that silently writes nowhere is worse than a stop.
 */
export function serviceClient(env: Env = process.env): SupabaseClient {
  if (service) return service;
  const url = projectUrl(env);
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) {
    throw new RetrievalConfigError(
      "No Supabase URL. Set NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) to the project the corpus lives in.",
      "NEXT_PUBLIC_SUPABASE_URL",
    );
  }
  if (!key) {
    throw new RetrievalConfigError(
      "The retrieval CLIs need SUPABASE_SERVICE_ROLE_KEY: RLS denies every other role access to the corpus.",
      "SUPABASE_SERVICE_ROLE_KEY",
    );
  }
  service = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-myfaithexperience-client": "retrieval-cli" } },
  });
  return service;
}

/**
 * The website's client. Null when Supabase is not configured, which is a
 * normal state: the site works without accounts, and the prayer route then
 * simply has no scripture to offer.
 */
export function anonClient(env: Env = process.env): SupabaseClient | null {
  if (anon) return anon;
  const url = projectUrl(env);
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  anon = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return anon;
}

export function serviceRpc(env: Env = process.env): RpcClient {
  return serviceClient(env) as unknown as RpcClient;
}

export function anonRpc(env: Env = process.env): RpcClient | null {
  return (anonClient(env) as unknown as RpcClient | null) ?? null;
}

/** Test seam: forget both clients so the next call re-reads the environment. */
export function resetClients(): void {
  service = null;
  anon = null;
}
