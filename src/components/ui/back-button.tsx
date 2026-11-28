"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

/**
 * "กลับ" for a public page opened from inside the app (the coach page has no app menu): goes back to the page the
 * visitor came from, or to `fallback` when there is none (a shared link, a QR scan, an installed app that was just opened).
 */
export function BackButton({ fallback, light = false }: { fallback: string; light?: boolean }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))}
      className={`-ml-1 inline-flex h-11 items-center gap-0.5 rounded-full pr-3 pl-1 text-[15px] font-medium ${light ? "text-white hover:bg-white/10" : "text-brand-ink hover:bg-surface-2"}`}
    >
      <ChevronLeft size={20} aria-hidden /> กลับ
    </button>
  );
}
