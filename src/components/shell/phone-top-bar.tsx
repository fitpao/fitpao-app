"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BackArrow } from "@/components/ui/back-arrow";
import type { NavItem } from "./nav";

/** the menu item this page belongs to: the longest menu link the path starts with (a zone root only matches itself) */
function sectionOf(items: NavItem[], path: string) {
  let best: NavItem | null = null;
  for (const i of items) {
    const root = i.href.split("/").filter(Boolean).length === 1;
    const hit = root ? path === i.href : path === i.href || path.startsWith(`${i.href}/`);
    if (hit && (!best || i.href.length > best.href.length)) best = i;
  }
  return best;
}

/**
 * The phone's top bar (V7, README 6.51–6.53; white with the purple logo since 6.62). On the role's home: the logo and the account.
 * On every other page: a back arrow, the logo and the page's own name (its heading; the menu it sits under while
 * the page is still loading), then the account. The arrow goes back to where the page was opened from, else up to that menu, else home.
 * Hidden on a page that draws its own header (the client home).
 */
export function PhoneTopBar({ hideAt, homeHref, items, logo, account }: { hideAt?: string; homeHref: string; items: NavItem[]; logo: React.ReactNode; account: React.ReactNode }) {
  const path = usePathname();
  const home = path === homeHref;
  // the page's name = its first heading (PageHeader and the like), read from the page itself so every page fits
  const [title, setTitle] = useState<{ path: string; text: string } | null>(null);
  useEffect(() => {
    if (home) return;
    const main = document.querySelector("main");
    if (!main) return;
    const read = () => {
      const text = main.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
      setTitle((t) => (t?.path === path && t.text === text ? t : { path, text }));
    };
    read();
    const mo = new MutationObserver(read); // headings that stream in after the first paint
    mo.observe(main, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [path, home]);
  if (hideAt && path === hideAt) return null;
  const sec = home ? null : sectionOf(items, path);
  const up = sec && sec.href !== path ? sec.href : homeHref;
  // a page that is itself a menu item takes the menu's name (a heading there can be a person or a level); others their heading
  const name = (sec?.href === path && sec.label) || (title?.path === path && title.text) || sec?.label || "";
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line bg-surface/95 px-2 text-ink backdrop-blur supports-[backdrop-filter]:bg-surface/85 md:hidden">
      {home ? <span className="pl-2">{logo}</span> : (
        <>
          <BackArrow fallback={up} />
          <span className="shrink-0 [&_img]:!h-[22px] [&_img]:!w-auto">{logo}</span>
          {name && <span aria-hidden className="mx-2 h-5 w-px shrink-0 bg-line" />}
          {name && <span className="min-w-0 truncate font-display text-[17px] font-semibold">{name}</span>}
        </>
      )}
      <span className="ml-auto shrink-0 pr-2">{account}</span>
    </header>
  );
}
