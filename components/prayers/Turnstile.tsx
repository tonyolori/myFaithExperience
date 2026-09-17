"use client";

import { useEffect, useRef } from "react";

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(
    el: HTMLElement,
    opts: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
      theme?: "light" | "dark" | "auto";
      size?: "normal" | "compact" | "flexible";
    },
  ): string;
  reset(id?: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (typeof window === "undefined") return new Promise(() => {});
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT_SRC;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject());
      s.onerror = () => reject(new Error("turnstile failed to load"));
      document.head.appendChild(s);
    });
  }
  return loading;
}

export interface TurnstileHandle {
  reset(): void;
}

/**
 * Cloudflare Turnstile widget (explicit render). Tokens are single-use;
 * call `reset` on the handle after each request.
 */
export default function Turnstile({
  siteKey,
  onToken,
  onExpire,
  handleRef,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  onExpire: () => void;
  handleRef?: React.MutableRefObject<TurnstileHandle | null>;
}) {
  const el = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  const onExpireRef = useRef(onExpire);
  onTokenRef.current = onToken;
  onExpireRef.current = onExpire;

  useEffect(() => {
    let id: string | null = null;
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !el.current) return;
        id = api.render(el.current, {
          sitekey: siteKey,
          theme: "light",
          size: "flexible",
          callback: (t) => onTokenRef.current(t),
          "expired-callback": () => onExpireRef.current(),
          "error-callback": () => onExpireRef.current(),
        });
        if (handleRef) {
          handleRef.current = { reset: () => id && api.reset(id) };
        }
      })
      .catch(() => {
        // The submit button stays disabled without a token.
      });
    return () => {
      cancelled = true;
      if (id && window.turnstile) window.turnstile.remove(id);
      if (handleRef) handleRef.current = null;
    };
  }, [siteKey, handleRef]);

  return <div ref={el} className="min-h-[65px]" />;
}
