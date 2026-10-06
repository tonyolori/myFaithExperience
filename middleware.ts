import { NextResponse, type NextRequest } from "next/server";

/**
 * Supabase sends a sign-in back to the Site URL, not /auth/callback, when the
 * redirect it was asked for isn't on its allow list — and the default email
 * templates (the only ones available without custom SMTP) can't be pointed at
 * the callback. Either way the link lands on "/?code=…". Forward it to the
 * callback, which exchanges the code for a session; the code is single-use
 * and only works in the browser that asked for the link.
 */
export function middleware(request: NextRequest) {
  if (!request.nextUrl.searchParams.has("code")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/auth/callback";
  return NextResponse.redirect(url);
}

export const config = { matcher: "/" };
