import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Supabase project origin (REST, Auth, Realtime) for connect-src. */
function supabaseOrigins(): string[] {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return [];
  try {
    const origin = new URL(url).origin;
    return [origin, origin.replace(/^http/, "ws")];
  } catch {
    return [];
  }
}

const TURNSTILE = "https://challenges.cloudflare.com";

/**
 * Content Security Policy. Allowed third parties: Google Fonts' static host
 * (fonts.gstatic.com), the Supabase project, and Cloudflare Turnstile.
 * Next.js needs inline scripts for hydration, and eval for HMR in dev only.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${TURNSTILE}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' https://fonts.gstatic.com data:",
  `connect-src 'self' ${[...supabaseOrigins(), TURNSTILE].join(" ")}`,
  `frame-src ${TURNSTILE}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
