"use client";

// The guide on the real pages: a ring around the button to tap with a tip next to it, a small "next mission" chip on
// other pages, and a short celebration when a mission gets done. Progress comes from /api/guide (the user's real data).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, Hourglass, X } from "lucide-react";
import { Mark } from "@/components/brand";
import { GuideIcon } from "./guide-icon";
import { guideDone, guideMissions, nextMission, onMissionPath, parseGuideState, type GuideMission, type GuideState } from "@/lib/guide";

const INVITED = "fitpao-guide-invited";
const seenKey = (role: string) => `fitpao-guide-seen-${role}`;
const CHIP_OFF = "fitpao-guide-chip-off";
const CELEBRATE_MS = 2000;

const store = {
  get(k: string, session = false) {
    try {
      return (session ? sessionStorage : localStorage).getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string, session = false) {
    try {
      (session ? sessionStorage : localStorage).setItem(k, v);
    } catch {
      /* private window: the guide still works for this visit */
    }
  },
};
const noop = () => () => {};
/** false on the server and during hydration, true after: positions depend on the window size, so draw only in the browser */
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);
const reducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

interface Box { x: number; y: number; w: number; h: number }
/** Where the target is on screen, followed every frame (it can move as the page scrolls or loads) */
function useTargetBox(selector: string | null, key: string) {
  const [box, setBox] = useState<Box | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setBox(null);
    setMissing(false);
    if (!selector) return;
    let raf = 0;
    let last = "";
    let scrolled = false;
    const t0 = performance.now();
    const loop = () => {
      const el = document.querySelector<HTMLElement>(selector);
      const r = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
      if (el && r && r.width > 0) {
        if (!scrolled && performance.now() - t0 > 350) {
          scrolled = true;
          if (r.top < 70 || r.bottom > window.innerHeight - 96) el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
        }
        const k = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)},${window.innerWidth},${window.innerHeight}`;
        if (k !== last) {
          last = k;
          setBox({ x: r.left, y: r.top, w: r.width, h: r.height });
          setMissing(false);
        }
      } else {
        if (last) {
          last = "";
          setBox(null);
        }
        if (performance.now() - t0 > 1200) setMissing(true);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [selector, key]);
  return { box, missing };
}

function Tip({ children, style, arrow, up }: { children: ReactNode; style: CSSProperties; arrow?: number; up?: boolean }) {
  return (
    <div className="guide-pop pointer-events-none fixed z-[46] rounded-2xl bg-strip px-3 py-2.5 text-strip-fg shadow-xl" style={style} role="note">
      {arrow != null && <span className="absolute size-3.5 rotate-45 bg-strip" style={{ left: arrow, ...(up ? { top: -6 } : { bottom: -6 }) }} aria-hidden />}
      <div className="relative flex items-start gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white">
          <Mark size={20} />
        </span>
        <p className="min-w-0 text-[14px] leading-snug">{children}</p>
      </div>
    </div>
  );
}

const CONFETTI = ["#7047EB", "#C7F36B", "#F5B82E", "#38BDF8", "#E2D8FF", "#321574"];
const PIECES = Array.from({ length: 30 }, (_, i) => ({
  left: (i * 37 + 11) % 100, delay: (i % 7) * 0.07, dur: 1.25 + (i % 5) * 0.16, dx: ((i * 29) % 80) - 40, rot: 300 + ((i * 53) % 420),
  w: 6 + (i % 3) * 2, color: CONFETTI[i % CONFETTI.length], round: i % 4 === 0,
}));
function Confetti() {
  return (
    <div className="pointer-events-none fixed inset-0 z-[56] overflow-hidden" aria-hidden>
      {PIECES.map((p, i) => (
        <span
          key={i}
          className="guide-confetti"
          style={{
            left: `${p.left}%`, width: p.w, height: p.round ? p.w : p.w * 1.6, background: p.color, borderRadius: p.round ? "50%" : 2,
            animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, ["--dx" as string]: `${p.dx}px`, ["--r" as string]: `${p.rot}deg`,
          }}
        />
      ))}
    </div>
  );
}

type Party = { m: GuideMission; n: number; total: number; all: boolean };

export function GuideSpotlight({ initial, home }: { initial: GuideState; home: string }) {
  const pathname = usePathname();
  const mounted = useMounted();
  const [state, setState] = useState<GuideState | null>(initial);
  const [invited, setInvited] = useState(false);
  const [chipOff, setChipOff] = useState(false);
  const [party, setParty] = useState<Party | null>(null);
  const [quietAfterAll, setQuietAfterAll] = useState(false);
  const queue = useRef<Party[]>([]);
  const seen = useRef<Set<string> | null>(null);

  // the server sends fresher data whenever the layout renders again
  useEffect(() => setState(initial), [initial]);
  useEffect(() => {
    setInvited(store.get(INVITED) === "1");
    setChipOff(store.get(CHIP_OFF, true) === "1");
    const on = () => {
      store.set(INVITED, "1");
      setInvited(true);
    };
    window.addEventListener("fitpao:invite", on);
    return () => window.removeEventListener("fitpao:invite", on);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/guide", { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { state: unknown };
      setState(j.state ? parseGuideState(j.state) : null);
    } catch {
      /* offline: keep what we have */
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [pathname, refresh]);
  useEffect(() => {
    const vis = () => document.visibilityState === "visible" && refresh();
    // a form was sent (set saved, check-in, photo, clip, message…): look again once the server has it
    const sent = () => [1500, 4000].forEach((ms) => window.setTimeout(refresh, ms));
    document.addEventListener("visibilitychange", vis);
    document.addEventListener("submit", sent, true);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("submit", sent, true);
    };
  }, [refresh]);

  const missions = useMemo(() => {
    if (!state) return [];
    const ms = guideMissions(state);
    // coach copied the invite link: wait for the first client instead of pointing at the button again
    return ms.map((m) => (m.key === "invite" && !m.done && invited ? { ...m, wait: "รอลูกค้าสมัครผ่านลิงก์ของคุณ" } : m));
  }, [state, invited]);
  const n = guideDone(missions);
  const cur = nextMission(missions);
  const role = state?.role ?? initial.role;

  // celebrate missions that get done while the user is here (not the ones done before this visit)
  useEffect(() => {
    if (!state) return;
    if (!seen.current) {
      const saved = new Set((store.get(seenKey(role)) ?? "").split(",").filter(Boolean));
      missions.filter((m) => m.done).forEach((m) => saved.add(m.key));
      seen.current = saved;
      store.set(seenKey(role), [...saved].join(","));
      return;
    }
    const fresh = missions.filter((m) => m.done && !seen.current!.has(m.key));
    if (!fresh.length) return;
    fresh.forEach((m) => seen.current!.add(m.key));
    store.set(seenKey(role), [...seen.current].join(","));
    queue.current.push(...fresh.map((m) => ({ m, n: missions.indexOf(m) + 1, total: missions.length, all: n === missions.length })));
    setParty((p) => p ?? queue.current.shift() ?? null);
  }, [missions]);
  useEffect(() => {
    if (!party) return;
    try {
      navigator.vibrate?.(30);
    } catch {
      /* not supported */
    }
    const t = window.setTimeout(() => {
      if (party.all && !queue.current.length) setQuietAfterAll(true);
      setParty(queue.current.shift() ?? null);
    }, CELEBRATE_MS);
    return () => window.clearTimeout(t);
  }, [party]);

  // poll gently while waiting for the other person (a client signing up, a clip arriving…)
  useEffect(() => {
    if (!cur?.wait) return;
    const t = window.setInterval(() => document.visibilityState === "visible" && refresh(), 30000);
    return () => window.clearInterval(t);
  }, [cur?.key, cur?.wait, refresh]);

  const onPath = onMissionPath(cur, pathname);
  // on the mission's page: check every few seconds and right after the highlighted button is used
  useEffect(() => {
    if (!onPath || !cur) return;
    const t = window.setInterval(() => document.visibilityState === "visible" && refresh(), 6000);
    const sel = cur.target;
    const click = (e: Event) => {
      if (sel && (e.target as Element | null)?.closest?.(sel)) [1500, 4000].forEach((ms) => window.setTimeout(refresh, ms));
    };
    document.addEventListener("click", click, true);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("click", click, true);
    };
  }, [onPath, cur?.key, cur?.target, refresh]);
  const selector = !party && cur && onPath && !cur.wait && cur.target ? cur.target : null;
  const { box, missing } = useTargetBox(selector, `${cur?.key}|${pathname}`);
  const [, force] = useState(0);
  useEffect(() => {
    const on = () => force((x) => x + 1);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  if (!mounted) return null;

  const celebration = party && (
    <div className="pointer-events-none fixed inset-0 z-[55] grid place-items-center px-6" role="status" aria-live="polite">
      <Confetti />
      <div key={party.m.key} className="guide-cele relative z-[57] flex w-full max-w-[300px] flex-col items-center rounded-2xl border border-line bg-surface px-6 pt-6 pb-5 text-center shadow-[var(--shadow-card)]">
        <span className="icon-tile grid size-20 place-items-center rounded-[24px]">
          <GuideIcon m={party.m} size={60} />
        </span>
        <p className="mt-3 text-sm font-semibold text-brand-ink">{party.all ? `ครบ ${party.total} ภารกิจแล้ว!` : `ภารกิจ ${party.n}/${party.total} สำเร็จ`}</p>
        <p className="font-display text-[26px] leading-tight font-bold">{party.m.badge}!</p>
        <p className="mt-1 text-[15px] text-muted">{party.all ? "ใช้งานฟิตเป้าได้ครบทุกส่วนแล้ว" : party.m.title}</p>
      </div>
    </div>
  );

  if (!state || state.hidden || quietAfterAll || !cur) return celebration || null;

  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const mobile = vw < 768;
  const top = mobile ? 56 : 0;
  const bottom = vh - (mobile ? 64 : 0);

  // on another page: a small chip with the next mission (the home page has the full card)
  if (!onPath) {
    if (party || chipOff || pathname === home) return celebration || null;
    return (
      <>
        {celebration}
        <div className="guide-pop fixed inset-x-0 z-[44] flex justify-center px-4" style={{ bottom: mobile ? "calc(76px + env(safe-area-inset-bottom, 0px))" : 20 }}>
          <div className="flex max-w-md min-w-0 items-center gap-2 rounded-full bg-strip py-1.5 pr-1.5 pl-3 text-sm text-strip-fg shadow-xl">
            <span className="num shrink-0 text-xs text-strip-fg/70">{n}/{missions.length}</span>
            <span className="min-w-0 truncate font-medium">{cur.wait ?? cur.title}</span>
            {cur.wait ? (
              <Hourglass size={14} className="shrink-0 text-strip-fg/70" aria-hidden />
            ) : cur.href ? (
              <Link href={cur.href} className="btn-3d inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold">
                ไปเลย <ArrowRight size={13} aria-hidden />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => {
                store.set(CHIP_OFF, "1", true);
                setChipOff(true);
              }}
              className="shrink-0 rounded-full p-1 text-strip-fg/70 hover:bg-white/10"
              aria-label="ซ่อนภารกิจถัดไปจนกว่าจะเปิดแอปใหม่"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </>
    );
  }

  // on the mission's page but nothing to point at (waiting, a long form, or the button isn't on screen today): a tip at the top
  if (cur.wait || !cur.target || (missing && !box)) {
    if (party || (!cur.wait && cur.target && !missing)) return celebration || null;
    const w = Math.min(340, vw - 24);
    return (
      <>
        {celebration}
        <Tip style={{ top: top + 10, left: Math.max(12, (vw - w) / 2), width: w }}>{cur.wait ?? cur.tip}</Tip>
      </>
    );
  }
  if (!box || party) return celebration || null;

  // the button scrolled out of sight: a chip that brings it back
  if (box.y + box.h < top + 4 || box.y > bottom - 4) {
    const up = box.y + box.h < top + 4;
    return (
      <button
        type="button"
        onClick={() => document.querySelector<HTMLElement>(selector!)?.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" })}
        className="guide-pop fixed left-1/2 z-[46] inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-strip px-4 py-2 text-sm font-semibold text-strip-fg shadow-xl"
        style={up ? { top: top + 8 } : { bottom: mobile ? 78 : 20 }}
      >
        {up ? <ArrowUp size={16} aria-hidden /> : <ArrowDown size={16} aria-hidden />} {cur.title}
      </button>
    );
  }

  const W = Math.min(300, vw - 24);
  const cx = box.x + box.w / 2;
  const left = Math.min(Math.max(cx - W / 2, 12), vw - W - 12);
  const arrow = Math.min(Math.max(cx - left - 7, 16), W - 30);
  const below = bottom - (box.y + box.h) >= 128 || bottom - (box.y + box.h) >= box.y - top;
  const pad = 6;
  return (
    <>
      <span className="guide-ring pointer-events-none fixed z-[45] rounded-[16px]" style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2 }} aria-hidden />
      <Tip key={cur.key} up={below} arrow={arrow} style={{ left, width: W, ...(below ? { top: box.y + box.h + pad + 10 } : { bottom: vh - box.y + pad + 10 }) }}>
        <span className="mb-0.5 block text-xs text-strip-fg/70">
          ภารกิจ {missions.indexOf(cur) + 1}/{missions.length} · {cur.title}
        </span>
        {cur.tip}
      </Tip>
    </>
  );
}
