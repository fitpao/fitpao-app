"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-runs the page on the server every few seconds while a payment is being confirmed (stops after `max` tries) */
export function AutoRefresh({ seconds = 4, max = 15 }: { seconds?: number; max?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      if (n > max) return clearInterval(t);
      router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds, max]);
  return null;
}
