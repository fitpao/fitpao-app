"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

const KEY = "fitpao:moved-in-app";

/** placed once in the app shell: notes that the visitor has moved between pages of the app in this tab */
export function NavMark() {
  const path = usePathname();
  useEffect(() => {
    try {
      const first = sessionStorage.getItem(`${KEY}:first`);
      if (!first) sessionStorage.setItem(`${KEY}:first`, path);
      else if (first !== path) sessionStorage.setItem(KEY, "1");
    } catch {
      /* storage blocked: the arrow falls back to its page */
    }
  }, [path]);
  return null;
}

/**
 * A small "<" that goes back to the page this one was opened from (README 6.44), or to `fallback` when the app
 * wasn't moved around in this tab yet (opened from a notification, a shared link, or an installed app just started).
 */
export function BackArrow({ fallback, className = "", light = false }: { fallback: string; className?: string; /** white arrow for a navy header (README 6.52) */ light?: boolean }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="ย้อนกลับ"
      onClick={() => {
        let moved = false;
        try { moved = sessionStorage.getItem(KEY) === "1"; } catch { /* see NavMark */ }
        if (moved && window.history.length > 1) router.back();
        else router.push(fallback);
      }}
      className={`grid size-10 shrink-0 place-items-center rounded-full ${light ? "text-white hover:bg-white/10" : "text-ink hover:bg-surface-2"} ${className}`}
    >
      <ArrowLeft size={22} aria-hidden />
    </button>
  );
}
