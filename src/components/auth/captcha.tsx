"use client";

import Script from "next/script";
import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
export const captchaOn = !!SITE_KEY;

/**
 * Cloudflare Turnstile ("I'm human" check) for sign-up, sign-in and password reset.
 * Its token goes in the form as "cf-turnstile-response": Supabase Auth checks it (Auth → Attack Protection → Captcha), or
 * the app does (lib/turnstile.ts) when auth calls forward the visitor IP. Its script loads under the page nonce CSP.
 * Shown only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set. A token works once, so it is refreshed after every reply.
 */
export function Captcha({ resetKey }: { resetKey?: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);

  const render = () => {
    if (!SITE_KEY || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, { sitekey: SITE_KEY, language: "th", theme: "light", size: "flexible" });
  };

  useEffect(() => {
    render();
    return () => {
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, []);

  useEffect(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, [resetKey]);

  if (!SITE_KEY) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={render} />
      <div ref={box} className="min-h-[65px]" />
    </>
  );
}
