// เฟส 4 Wellness (README 6.46): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { isMonth, monthEnd, monthTh, overdue, prevMonth, KIND_VENUES, readAnswer, readReferral, cancelStatus, feeTotal, licenceOk, listableNow, openStarts, readHours, readProvider, readService } from "./wellness";

const P = (o = {}) => ({ kind: "physio" as const, status: "active", licence_no: "PT-1", licence_verified_at: "2026-11-01T00:00:00Z", licence_expires: "2027-11-01", ...o });

test("who is shown", () => {
  assert.ok(licenceOk(P(), "2026-11-21"));
  assert.ok(!licenceOk(P({ licence_verified_at: null }), "2026-11-21"), "not checked");
  assert.ok(!licenceOk(P({ licence_expires: "2026-11-20" }), "2026-11-21"), "ran out");
  assert.ok(licenceOk({ ...P(), kind: "yoga", licence_no: null, licence_verified_at: null }, "2026-11-21"), "yoga may have none");
  assert.ok(!licenceOk({ ...P(), kind: "yoga", licence_verified_at: null }, "2026-11-21"), "…but a certificate given must be checked");
  assert.ok(!listableNow(P(), () => false, "2026-11-21"), "switched off");
  assert.ok(!listableNow(P({ status: "draft" }), () => true, "2026-11-21"));
});

test("open times", () => {
  // Saturday 21 Nov 2026 08:30 in Bangkok; open every day 09:00–12:00; a 60-minute service
  const now = Date.parse("2026-11-21T01:30:00Z");
  const hours = [1, 2, 3, 4, 5, 6, 7].map((dow) => ({ dow, start_min: 540, end_min: 720 }));
  const s = openStarts(hours, 60, [{ starts_at: "2026-11-21T03:00:00Z", minutes: 60 }], now, 2);
  const bkk = s.map((t) => new Date(t + 7 * 3600_000).toISOString().slice(5, 16).replace("T", " "));
  // 09:00 is less than an hour ahead; 09:30 would run into the booking at 10:00
  assert.deepEqual(bkk, ["11-21 11:00", "11-22 09:00", "11-22 09:30", "11-22 10:00", "11-22 10:30", "11-22 11:00"]);
});

test("fees and cancelling", () => {
  assert.deepEqual(feeTotal([{ status: "done", price_satang: 120000, fee_pct: 10 }, { status: "canceled", price_satang: 90000, fee_pct: 10 }, { status: "done", price_satang: 90000, fee_pct: 15 }]), { count: 2, sales: 210000, fee: 12000 + 13500 });
  const at = "2026-11-22T10:00:00Z";
  assert.equal(cancelStatus(at, Date.parse(at) - 13 * 3600_000, true), "canceled");
  assert.equal(cancelStatus(at, Date.parse(at) - 3 * 3600_000, true), "late_cancel");
  assert.equal(cancelStatus(at, Date.parse(at) - 3 * 3600_000, false), "canceled", "the provider cancels: never the client's fault");
});

test("what the team types", () => {
  const form = (o: Record<string, string | string[]>) => ({ f: (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null), all: (k: string) => (Array.isArray(o[k]) ? (o[k] as string[]) : []) });
  const ok = form({ kind: "physio", name: " ฟิซิโอพลัส ", venues: ["clinic", "home", "space"], fee_pct: "10", status: "active", licence_expires: "2027-01-31" });
  const r = readProvider(ok.f, ok.all);
  assert.equal(r.error, undefined);
  assert.deepEqual([r.p!.name, r.p!.venues, r.p!.fee_pct], ["ฟิซิโอพลัส", ["clinic", "home"], 10]);
  const bad = (o: Record<string, string | string[]>) => { const x = form({ kind: "physio", name: "x", venues: ["clinic"], fee_pct: "10", ...o }); return readProvider(x.f, x.all).error; };
  assert.match(bad({ kind: "spa" }) ?? "", /ประเภท/);
  assert.match(bad({ venues: [] }) ?? "", /สถานที่/);
  assert.match(bad({ fee_pct: "60" }) ?? "", /0–50/);
  assert.match(bad({ maps_url: "javascript:alert(1)" }) ?? "", /https/);
  assert.deepEqual(readService((k) => ({ name: "นวดกีฬา", minutes: "90", price: "1,300" } as Record<string, string>)[k] ?? null).s, { name: "นวดกีฬา", minutes: 90, price_satang: 130000 });
  assert.match(readService((k) => ({ name: "x", minutes: "50", price: "100" } as Record<string, string>)[k] ?? null).error ?? "", /15/);
  assert.deepEqual(readHours((k) => ({ dow: "6", start: "09:00", end: "15:30" } as Record<string, string>)[k] ?? null).h, { dow: 6, start_min: 540, end_min: 930 });
  assert.ok(readHours((k) => ({ dow: "6", start: "09:00", end: "09:15" } as Record<string, string>)[k] ?? null).error);
});

test("where each kind works, referrals and answers", () => {
  assert.deepEqual(KIND_VENUES.massage, ["shop"]);
  const form = (o: Record<string, string | string[]>) => ({ f: (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null), all: (k: string) => (Array.isArray(o[k]) ? (o[k] as string[]) : []) });
  const m = form({ kind: "massage", name: "นวดดี", venues: ["shop", "home"], fee_pct: "15", status: "active" });
  assert.match(readProvider(m.f, m.all).error ?? "", /ไปหาที่บ้าน/, "no massage at home");
  const ok = form({ kind: "massage", name: "นวดดี", venues: ["shop"], fee_pct: "15", status: "active" });
  assert.equal(readProvider(ok.f, ok.all).error, undefined);
  const f = (o: Record<string, string>) => (k: string) => o[k] ?? null;
  assert.match(readReferral(f({ reason: "ปวด" })).error ?? "", /5–500/);
  assert.deepEqual(readReferral(f({ reason: "เข่าขวาเจ็บตอนสควอทลึก", share_health: "on" })).r, { reason: "เข่าขวาเจ็บตอนสควอทลึก", share_health: true });
  assert.match(readAnswer(f({ answer: "limits" })).error ?? "", /ข้อห้าม/);
  assert.deepEqual(readAnswer(f({ answer: "ok" })).a, { status: "ok", note: "", until: null });
  assert.deepEqual(readAnswer(f({ answer: "rest", note: "พักขา 2 สัปดาห์", until: "2026-12-05" })).a, { status: "rest", note: "พักขา 2 สัปดาห์", until: "2026-12-05" });
});

test("billing months", () => {
  assert.equal(prevMonth("2026-11-21"), "2026-10");
  assert.equal(prevMonth("2027-01-05"), "2026-12");
  assert.equal(monthEnd("2026-02"), "2026-02-28");
  assert.equal(monthEnd("2028-02"), "2028-02-29");
  assert.equal(monthEnd("2026-12"), "2026-12-31");
  assert.ok(isMonth("2026-11") && !isMonth("2026-13") && !isMonth("2026-1") && !isMonth(null));
  assert.equal(monthTh("2026-11"), "พฤศจิกายน 2569");
  assert.ok(overdue({ status: "issued", due_on: "2026-11-20" }, "2026-11-21"));
  assert.ok(!overdue({ status: "issued", due_on: "2026-11-21" }, "2026-11-21"), "due today is not late");
  assert.ok(!overdue({ status: "paid", due_on: "2026-11-01" }, "2026-11-21"));
});
