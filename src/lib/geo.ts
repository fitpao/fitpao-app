/**
 * Map positions without a map API: the admin pastes a Google Maps link for a gym and we read the coordinates
 * out of it; check-ins later compare the phone's GPS position with the gym's. Safe in the browser.
 */
export interface LatLng { lat: number; lng: number }

const ok = (lat: number, lng: number): LatLng | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat: round(lat), lng: round(lng) } : null;
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * Coordinates from the kinds of link Google Maps gives:
 *  - a place page        …/place/…/@13.7797,100.5446,17z/data=…!3d13.7799!4d100.5449  (the !3d!4d pin wins over the view)
 *  - a pin or search     …?q=13.7797,100.5446  ·  …?ll=…  ·  …/search/13.7797,+100.5446
 *  - plain "lat, lng"    13.7797, 100.5446 (what "copy coordinates" gives)
 * Short links (maps.app.goo.gl) have no coordinates in them: resolve them on the server first (resolveMapsLink).
 */
export function latLngFromText(input: string): LatLng | null {
  let s: string;
  try { s = decodeURIComponent(input.trim().replace(/\+/g, " ")); } catch { return null; } // a broken %-escape: not a link we can read
  const pin = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pin) return ok(Number(pin[1]), Number(pin[2]));
  const at = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (at) return ok(Number(at[1]), Number(at[2]));
  const q = s.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (q) return ok(Number(q[1]), Number(q[2]));
  const search = s.match(/\/(?:search|dir\/[^/]*)\/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (search) return ok(Number(search[1]), Number(search[2]));
  const plain = s.match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
  if (plain) return ok(Number(plain[1]), Number(plain[2]));
  return null;
}

export const isShortMapsLink = (s: string) => /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(s.trim());
export const isMapsLink = (s: string) => /^https:\/\/((www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(s.trim());

/** distance in metres (haversine), for "is the phone at the gym?" */
export function metres(a: LatLng, b: LatLng) {
  const R = 6_371_000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const km = (m: number) => (m < 1000 ? `${Math.round(m)} ม.` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} กม.`);

/** a link that opens Google Maps (app or web) at this point: free, no API key */
export const mapsLink = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
export const directionsLink = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

/**
 * Follow a short Google Maps link (maps.app.goo.gl/…) to the full link, which has the coordinates in it.
 * Server only in practice (browsers can't read cross-site redirects). Only the short-link hosts are ever fetched,
 * and only to read their redirect; where it points is parsed, never fetched. null if it doesn't lead to Google Maps.
 */
export async function resolveMapsLink(url: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  let cur = url.trim();
  for (let hop = 0; hop < 3 && isShortMapsLink(cur); hop++) {
    let res: Response;
    try {
      res = await fetchImpl(cur, { redirect: "manual", signal: AbortSignal.timeout(5000), headers: { "user-agent": "Mozilla/5.0 (fitpao gym locator)" } });
    } catch {
      return null;
    }
    const loc = res.headers.get("location");
    if (!loc || res.status < 300 || res.status > 399) return null;
    try {
      cur = new URL(loc, cur).toString();
    } catch {
      return null;
    }
  }
  if (isShortMapsLink(cur)) return null;
  // Google sometimes sends visitors through its consent page first, with the real link in ?continue=
  try {
    const u = new URL(cur);
    const cont = u.hostname.startsWith("consent.google.") ? u.searchParams.get("continue") : null;
    if (cont) cur = cont;
  } catch {
    return null;
  }
  return isMapsLink(cur) ? cur : null;
}
