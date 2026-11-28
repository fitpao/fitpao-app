// ติดตั้งแอป (PWA): which install path each phone/browser gets: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { externalBrowserUrl, installMode, isIOS, snoozed } from "./pwa";

const UA = {
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0",
  lineIOS: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/15.10.0",
  lineAndroid: "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Line/15.10.1/IAB",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.40.108;]",
  instagram: "Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0",
  desktopChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
};
const mode = (ua: string, o: { standalone?: boolean; canPrompt?: boolean; touchPoints?: number } = {}) =>
  installMode({ ua, standalone: o.standalone ?? false, canPrompt: o.canPrompt ?? false, touchPoints: o.touchPoints });

test("opened from the home screen → nothing to install", () => {
  for (const ua of Object.values(UA)) assert.equal(mode(ua, { standalone: true, canPrompt: true }), "installed");
});

test("iPhone and iPad use Share → Add to Home Screen", () => {
  assert.equal(mode(UA.iphoneSafari), "ios");
  assert.equal(mode(UA.iphoneChrome), "ios", "Chrome on iOS 16.4+ can add to the home screen too");
  assert.equal(mode(UA.ipad, { touchPoints: 5 }), "ios", "iPadOS says Macintosh but has touch");
  assert.equal(isIOS(UA.macSafari, 0), false);
  assert.equal(mode(UA.macSafari), "none", "Safari on a Mac: no card");
});

test("Android: the browser's dialog when offered, else its menu", () => {
  assert.equal(mode(UA.androidChrome, { canPrompt: true }), "prompt");
  assert.equal(mode(UA.androidChrome), "android-menu");
  assert.equal(mode(UA.androidFirefox), "android-menu");
  assert.equal(mode(UA.desktopChrome, { canPrompt: true }), "prompt");
  assert.equal(mode(UA.desktopChrome), "none");
});

test("inside LINE / Facebook / Instagram: open in the browser first", () => {
  assert.equal(mode(UA.lineIOS), "line");
  assert.equal(mode(UA.lineAndroid, { canPrompt: true }), "line", "LINE wins over a stray prompt");
  assert.equal(mode(UA.facebook), "in-app");
  assert.equal(mode(UA.instagram), "in-app");
});

test("LINE external-browser link keeps the page and its query", () => {
  assert.equal(externalBrowserUrl("https://fitpao.app/client?tab=1"), "https://fitpao.app/client?tab=1&openExternalBrowser=1");
  assert.equal(externalBrowserUrl("https://fitpao.app/client?openExternalBrowser=1"), "https://fitpao.app/client?openExternalBrowser=1");
  assert.equal(externalBrowserUrl("not a url"), "not a url");
});

test("ไว้ทีหลัง hides the home card for 30 days", () => {
  const day = 86_400_000;
  const now = Date.UTC(2026, 10, 12);
  assert.equal(snoozed(null, now), false);
  assert.equal(snoozed(now - 29 * day, now), true);
  assert.equal(snoozed(now - 31 * day, now), false);
  assert.equal(snoozed(Number.NaN, now), false);
});
