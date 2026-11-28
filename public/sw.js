/*
 * ฟิตเป้า service worker: makes the site installable and shows /offline.html when there is no internet.
 * Pages and API answers are NEVER cached (they hold health data and must always be fresh): they go straight to the
 * network. Only build files (/_next/static, names change every deploy) and brand images are kept, for speed.
 */
const VERSION = "fitpao-v4"; // v4 (6.62): new FitPao logo and icons under the same /brand/ names, so the old cached copies go
const STATIC = `${VERSION}-static`;
const OFFLINE = "/offline.html";
const OFFLINE_JS = "/offline.js"; // the offline page's script (a file, so the page needs no inline script)
const ALWAYS = [OFFLINE, OFFLINE_JS];
const KEEP = 160; // newest build files kept; older deploys' files are dropped

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC)
      .then((c) => c.addAll([...ALWAYS, "/brand/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(`${VERSION}-`)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  const extra = keys.filter((r) => !ALWAYS.includes(new URL(r.url).pathname)).length - KEEP;
  for (let i = 0; i < extra; i++) if (!ALWAYS.includes(new URL(keys[i].url).pathname)) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // a page: always from the network; offline → the offline page (nothing personal is stored on the phone)
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
    return;
  }

  if (url.pathname === OFFLINE_JS) {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_JS).then((r) => r || Response.error())));
    return;
  }

  // build files and brand images: from the phone if we have them, else the network (and keep a copy)
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === "basic") {
          await cache.put(req, res.clone());
          trim(cache);
        }
        return res;
      }),
    );
  }
  // everything else (API, images from storage, RSC data): untouched
});

// notifications on the phone (README 6.45): the server sends {title, body, url, tag}; tapping opens the page
self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch (e) {
    d = { title: event.data ? event.data.text() : "ฟิตเป้า" };
  }
  const url = typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/";
  event.waitUntil(
    self.registration.showNotification(d.title || "ฟิตเป้า", {
      body: d.body || "",
      icon: "/brand/icon-192.png",
      badge: "/brand/icon-192.png",
      tag: d.tag || undefined,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
