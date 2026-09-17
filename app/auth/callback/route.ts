import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * Where every sign-in lands.
 *
 *   ?code=…                       Google (PKCE) — exchanged for a session.
 *   ?token_hash=…&type=email      Magic link — verified directly, so the link
 *                                 works even when opened on a different device
 *                                 from the one that asked for it.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = publicOrigin(request, url);
  const next = safeNext(url.searchParams.get("next"));
  const supabase = await getServerSupabase();
  if (!supabase) return redirect(origin, "/sign-in?error=unavailable");

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return redirect(origin, next);
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return redirect(origin, next);
  }
  return redirect(origin, "/sign-in?error=link");
}

function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/journey";
  return value;
}

/** Behind a proxy (Vercel) the public host arrives in x-forwarded-host. */
function publicOrigin(request: Request, url: URL): string {
  const host = request.headers.get("x-forwarded-host");
  if (host && process.env.NODE_ENV === "production") return `https://${host}`;
  return url.origin;
}

function redirect(origin: string, path: string) {
  return NextResponse.redirect(new URL(path, origin));
}
