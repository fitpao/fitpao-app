"use client";

// "ติดตั้งฟิตเป้าไว้บนมือถือ": the right steps for this phone (Android dialog, iPhone Share menu, LINE / Facebook in-app
// browsers). Home page: a card that can be put off for 30 days. Account page: a row that's always there until installed.
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, ChevronRight, Download, Ellipsis, EllipsisVertical, ExternalLink, Share, Smartphone, SquarePlus, X } from "lucide-react";
import { Mark } from "@/components/brand";
import { externalBrowserUrl, installMode, snoozed, type InstallMode } from "@/lib/pwa";
import { pwaStore } from "./pwa-setup";

const SNOOZE = "fitpao-install-later";
const noop = () => () => {};

function readSnooze() {
  try {
    const v = localStorage.getItem(SNOOZE);
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}
function standalone() {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}
const coarse = () => {
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
};

/** this browser's install path; "none" on the server and during hydration (it depends on the device) */
function useInstall(): { mode: InstallMode; phone: boolean } {
  const canPrompt = useSyncExternalStore(pwaStore.subscribe, pwaStore.canPrompt, () => false);
  const installed = useSyncExternalStore(pwaStore.subscribe, pwaStore.installed, () => false);
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return { mode: "none", phone: false };
  const mode = installed ? "installed" : installMode({ ua: navigator.userAgent, standalone: standalone(), canPrompt, touchPoints: navigator.maxTouchPoints });
  return { mode, phone: coarse() || (mode !== "prompt" && mode !== "none" && mode !== "installed") };
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-ink">{n}</span>
      <span className="min-w-0 pt-0.5 text-[15px] leading-snug">{children}</span>
    </li>
  );
}
const Key = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-1.5 py-px align-[-2px] text-[13px] font-medium">{children}</span>
);

function Body({ mode, onInstalled }: { mode: InstallMode; onInstalled: () => void }) {
  const [busy, setBusy] = useState(false);
  if (mode === "prompt")
    return (
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          if (await pwaStore.prompt()) onInstalled();
          setBusy(false);
        }}
        className="btn-3d inline-flex h-11 items-center gap-2 self-start rounded-full px-5 text-[15px] font-semibold disabled:opacity-60"
      >
        <Download size={18} aria-hidden /> ติดตั้งแอป
      </button>
    );
  if (mode === "ios")
    return (
      <ol className="flex flex-col gap-2.5">
        <Step n={1}>
          แตะปุ่มแชร์ <Key><Share size={14} aria-hidden /></Key> ของ Safari <span className="text-muted">(ถ้าไม่เห็น แตะ <Key><Ellipsis size={14} aria-hidden /></Key> ก่อน)</span>
        </Step>
        <Step n={2}>
          เลือก <Key><SquarePlus size={14} aria-hidden /> เพิ่มไปยังหน้าจอโฮม</Key>
        </Step>
        <Step n={3}>
          แตะ <Key>เพิ่ม</Key> แล้วเปิดฟิตเป้าจากไอคอนบนหน้าจอ <span className="text-muted">(ครั้งแรกอาจต้องเข้าสู่ระบบอีกครั้ง)</span>
        </Step>
      </ol>
    );
  if (mode === "android-menu")
    return (
      <ol className="flex flex-col gap-2.5">
        <Step n={1}>
          แตะเมนู <Key><EllipsisVertical size={14} aria-hidden /></Key> มุมขวาบนของเบราว์เซอร์
        </Step>
        <Step n={2}>
          เลือก <Key>ติดตั้งแอป</Key> หรือ <Key>เพิ่มลงในหน้าจอหลัก</Key>
        </Step>
      </ol>
    );
  if (mode === "line")
    return (
      <div className="flex flex-col gap-2.5">
        <p className="text-[15px] leading-snug">ในแอป LINE ติดตั้งไม่ได้ เปิดหน้านี้ในเบราว์เซอร์ก่อน แล้วติดตั้งจากที่นั่น <span className="text-muted">(อาจต้องเข้าสู่ระบบอีกครั้ง)</span></p>
        <a href={externalBrowserUrl(window.location.href)} className="btn-3d inline-flex h-11 items-center gap-2 self-start rounded-full px-5 text-[15px] font-semibold">
          <ExternalLink size={18} aria-hidden /> เปิดในเบราว์เซอร์
        </a>
      </div>
    );
  if (mode === "in-app")
    return (
      <ol className="flex flex-col gap-2.5">
        <Step n={1}>
          แตะ <Key><Ellipsis size={14} aria-hidden /></Key> หรือ <Key><EllipsisVertical size={14} aria-hidden /></Key> ของแอปนี้ แล้วเลือก <Key>เปิดในเบราว์เซอร์</Key>
        </Step>
        <Step n={2}>ติดตั้งจากเบราว์เซอร์ ระบบจะบอกขั้นตอนอีกครั้ง</Step>
      </ol>
    );
  return null;
}

const Done = () => (
  <p className="flex items-center gap-2 text-[15px] font-medium text-green">
    <Check size={18} aria-hidden /> ติดตั้งแล้ว เปิดฟิตเป้าจากไอคอนบนหน้าจอได้เลย
  </p>
);

/** Home page: on phones only, until installed or put off */
export function InstallCard() {
  const { mode, phone } = useInstall();
  const [later, setLater] = useState<number | null | undefined>(undefined);
  const [done, setDone] = useState(false);
  const snoozedAt = later === undefined && mode !== "none" ? readSnooze() : (later ?? null);
  if (done)
    return (
      <section className="rounded-[16px] border border-line bg-surface px-4 py-3">
        <Done />
      </section>
    );
  if (!phone || mode === "none" || mode === "installed" || snoozed(snoozedAt, Date.now())) return null;
  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-line bg-surface p-4" aria-labelledby="install-title">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-[14px] border border-line bg-white">
          <Mark size={30} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="install-title" className="text-base font-semibold">ติดตั้งฟิตเป้าไว้บนมือถือ</h2>
          <p className="text-sm text-muted">เปิดจากหน้าจอโฮมได้ทันที เต็มจอเหมือนแอป ไม่ต้องโหลดจาก App&nbsp;Store</p>
        </div>
        <button
          type="button"
          onClick={() => {
            const now = Date.now();
            try {
              localStorage.setItem(SNOOZE, String(now));
            } catch {
              /* private window: hidden for this visit */
            }
            setLater(now);
          }}
          className="-mt-1 -mr-1 shrink-0 rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"
          aria-label="ไว้ทีหลัง"
          title="ไว้ทีหลัง"
        >
          <X size={18} />
        </button>
      </div>
      <Body mode={mode} onInstalled={() => setDone(true)} />
    </section>
  );
}

/** Account page: a row that opens the steps (or the install dialog straight away) */
export function InstallRow() {
  const { mode } = useInstall();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <section className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">
        <Done />
      </section>
    );
  if (mode === "none" || mode === "installed") return null;
  const direct = mode === "prompt";
  return (
    <section className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
      <button
        type="button"
        aria-expanded={direct ? undefined : open}
        onClick={async () => {
          if (!direct) return setOpen((o) => !o);
          if (await pwaStore.prompt()) setDone(true);
        }}
        className="flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
      >
        <Smartphone size={20} className="shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1 text-[15px]">ติดตั้งแอปฟิตเป้าบนมือถือ</span>
        {direct ? <Download size={18} className="shrink-0 text-muted" aria-hidden /> : <ChevronRight size={18} className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />}
      </button>
      {open && !direct && (
        <div className="border-t border-line px-4 py-3">
          <Body mode={mode} onInstalled={() => setDone(true)} />
        </div>
      )}
    </section>
  );
}
