// Gym positions from Google Maps links, distances for check-ins: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { directionsLink, isMapsLink, isShortMapsLink, km, latLngFromText, mapsLink, metres } from "./geo";

test("coordinates come out of the links Google Maps gives", () => {
  const place = "https://www.google.com/maps/place/Some+Gym/@13.7797,100.5446,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d13.779912!4d100.544987!16s";
  assert.deepEqual(latLngFromText(place), { lat: 13.779912, lng: 100.544987 }, "the pin wins over the map view");
  assert.deepEqual(latLngFromText("https://www.google.com/maps/@13.7563,100.5018,15z"), { lat: 13.7563, lng: 100.5018 });
  assert.deepEqual(latLngFromText("https://maps.google.com/?q=13.7563,100.5018"), { lat: 13.7563, lng: 100.5018 });
  assert.deepEqual(latLngFromText("https://www.google.com/maps/search/?api=1&query=13.7563%2C100.5018"), { lat: 13.7563, lng: 100.5018 });
  assert.deepEqual(latLngFromText("https://www.google.com/maps/search/13.7563,+100.5018"), { lat: 13.7563, lng: 100.5018 });
  assert.deepEqual(latLngFromText("https://www.google.com/maps?ll=7.8804,98.3923&z=14"), { lat: 7.8804, lng: 98.3923 });
  assert.deepEqual(latLngFromText(" 13.756331, 100.501765 "), { lat: 13.756331, lng: 100.501765 }, "what “copy coordinates” gives");
  assert.deepEqual(latLngFromText("13.7563312345,100.5017654321"), { lat: 13.756331, lng: 100.501765 }, "6 decimals ≈ 10 cm");
  assert.deepEqual(latLngFromText("-33.8688, 151.2093"), { lat: -33.8688, lng: 151.2093 });
});

test("things that aren't a position are refused", () => {
  for (const bad of ["", "ฟิตเนส อารีย์", "https://maps.app.goo.gl/AbCdEf123", "0,0", "0.0, 0.0", "95.1, 100.2", "13.7, 190.5", "https://www.google.com/maps/place/Some+Gym", "13, 100"])
    assert.equal(latLngFromText(bad), null, bad);
});

test("which links are maps links, and which need resolving first", () => {
  assert.equal(isShortMapsLink("https://maps.app.goo.gl/AbCdEf123"), true);
  assert.equal(isShortMapsLink("https://goo.gl/maps/AbCdEf123"), true);
  assert.equal(isShortMapsLink("https://www.google.com/maps/@13.7,100.5,15z"), false);
  assert.equal(isMapsLink("https://www.google.com/maps/@13.7,100.5,15z"), true);
  assert.equal(isMapsLink("https://www.google.co.th/maps/place/x"), true);
  assert.equal(isMapsLink("https://maps.google.com/?q=1,2"), true);
  assert.equal(isMapsLink("https://maps.app.goo.gl/x"), true);
  for (const bad of ["http://maps.app.goo.gl/x", "https://evil.example/maps.app.goo.gl/x", "https://maps.app.goo.gl.evil.example/x", "javascript:alert(1)"])
    assert.equal(isMapsLink(bad) && isShortMapsLink(bad), false, bad);
});

test("distances for “is the phone at the gym?”", () => {
  const a = { lat: 13.7563, lng: 100.5018 };
  assert.equal(metres(a, a), 0);
  const b = { lat: 13.7563 + 0.0009, lng: 100.5018 }; // ~100 m north
  assert.ok(Math.abs(metres(a, b) - 100) < 1, String(metres(a, b)));
  const cnx = { lat: 18.7883, lng: 98.9853 };
  assert.ok(Math.abs(metres(a, cnx) / 1000 - 584) < 5, "Bangkok → Chiang Mai ≈ 584 km");
  assert.equal(km(85.4), "85 ม.");
  assert.equal(km(1234), "1.2 กม.");
  assert.equal(km(23456), "23 กม.");
  assert.equal(mapsLink(a), "https://www.google.com/maps/search/?api=1&query=13.7563,100.5018");
  assert.equal(directionsLink(a), "https://www.google.com/maps/dir/?api=1&destination=13.7563,100.5018");
});

test("short links are followed by their redirect only, and must land on Google Maps", async () => {
  const { resolveMapsLink } = await import("./geo");
  const fetched: string[] = [];
  const fake = (to: Record<string, string>) => (async (u: string | URL | Request) => {
    const url = String(u);
    fetched.push(url);
    return new Response(null, to[url] ? { status: 302, headers: { location: to[url] } } : { status: 200 });
  }) as typeof fetch;
  const full = "https://www.google.com/maps/place/X/@13.75,100.5,17z/data=!3d13.7563!4d100.5018";
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/abc", fake({ "https://maps.app.goo.gl/abc": full })), full);
  assert.deepEqual(fetched, ["https://maps.app.goo.gl/abc"], "only the short link is fetched");
  const consent = `https://consent.google.com/ml?continue=${encodeURIComponent(full)}&gl=TH`;
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/c", fake({ "https://maps.app.goo.gl/c": consent })), full, "the consent page's continue= link");
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/e", fake({ "https://maps.app.goo.gl/e": "https://evil.example/maps" })), null, "lands elsewhere: refused");
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/n", fake({})), null, "no redirect: nothing to read");
  const loop = fake({ "https://maps.app.goo.gl/a": "https://maps.app.goo.gl/b", "https://maps.app.goo.gl/b": "https://maps.app.goo.gl/a" });
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/a", loop), null, "a redirect loop stops");
  const boom = (async () => { throw new Error("offline"); }) as typeof fetch;
  assert.equal(await resolveMapsLink("https://maps.app.goo.gl/x", boom), null);
  assert.equal(await resolveMapsLink(full, boom), full, "a full link needs no fetch");
});
