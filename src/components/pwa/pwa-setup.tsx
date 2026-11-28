"use client";

// Mounted once in the root layout: registers the service worker (production only) and keeps the browser's install
// offer (beforeinstallprompt), which can fire on any page, for the "ติดตั้งแอป" card to use later.
import { useEffect } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let offer: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const pwaStore = {
  subscribe(f: () => void) {
    subs.add(f);
    return () => subs.delete(f);
  },
  canPrompt: () => offer != null,
  installed: () => installedNow,
  /** opens the browser's install dialog; true when the user accepted */
  async prompt() {
    const e = offer;
    if (!e) return false;
    offer = null;
    emit();
    try {
      await e.prompt();
      return (await e.userChoice).outcome === "accepted";
    } catch {
      return false;
    }
  },
};

export function PwaSetup() {
  useEffect(() => {
    const onOffer = (e: Event) => {
      e.preventDefault(); // our card offers it at a better moment than the browser's mini-bar
      offer = e as BeforeInstallPromptEvent;
      emit();
    };
    const onInstalled = () => {
      offer = null;
      installedNow = true;
      emit();
    };
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
        /* no service worker (private mode, old browser): the site works the same, just no offline page */
      });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onOffer);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}
