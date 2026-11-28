/**
 * "ติดตั้งแอป" (PWA): which install path this phone/browser has. Pure so it can be tested; the browser bits live in
 * components/pwa/*. Pages are never cached on the phone (health data stays on the server), see public/sw.js.
 */
export type InstallMode =
  /** already opened from the home screen */
  | "installed"
  /** Chrome / Edge / Samsung on Android or a computer: one button opens the browser's own install dialog */
  | "prompt"
  /** iPhone / iPad: Share → Add to Home Screen (Safari, and Chrome/Edge/Firefox on iOS 16.4+) */
  | "ios"
  /** inside LINE: open in the phone's browser first (?openExternalBrowser=1 does that) */
  | "line"
  /** inside Facebook / Instagram / Messenger / TikTok: open in the browser from their menu */
  | "in-app"
  /** Android browser that hasn't offered its dialog (yet): the browser menu has "Install app" / "Add to Home screen" */
  | "android-menu"
  /** a computer without an install dialog (Safari, Firefox): nothing to show */
  | "none";

export interface InstallEnv {
  ua: string;
  /** display-mode: standalone, or navigator.standalone on iOS */
  standalone: boolean;
  /** a beforeinstallprompt event is waiting */
  canPrompt: boolean;
  /** navigator.maxTouchPoints (iPadOS says "Macintosh") */
  touchPoints?: number;
}

export const isIOS = (ua: string, touchPoints = 0) => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
export const isAndroid = (ua: string) => /Android/i.test(ua);
const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|musical_ly|TikTok|BytedanceWebview|Twitter|Threads/i;

export function installMode(e: InstallEnv): InstallMode {
  if (e.standalone) return "installed";
  if (/\bLine\//i.test(e.ua)) return "line";
  if (IN_APP.test(e.ua)) return "in-app";
  if (e.canPrompt) return "prompt";
  if (isIOS(e.ua, e.touchPoints)) return "ios";
  if (isAndroid(e.ua)) return "android-menu";
  return "none";
}

/** LINE opens links carrying openExternalBrowser=1 in the phone's own browser */
export function externalBrowserUrl(href: string): string {
  try {
    const u = new URL(href);
    u.searchParams.set("openExternalBrowser", "1");
    return u.toString();
  } catch {
    return href;
  }
}

/** the home-page card comes back this long after "ไว้ทีหลัง" */
export const INSTALL_SNOOZE_DAYS = 30;
export const snoozed = (dismissedAt: number | null, now: number) =>
  dismissedAt != null && Number.isFinite(dismissedAt) && now - dismissedAt < INSTALL_SNOOZE_DAYS * 86_400_000;
