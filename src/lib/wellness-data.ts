import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import { todayISO } from "@/lib/dates";
import { INJURY_AREAS, type InjuryArea } from "@/lib/intake";
import { feeOf, feeTotal, licenceOk, monthEnd, W_KINDS, type Hours, type InvoiceStatus, type Venue, type WKind } from "@/lib/wellness";

/**
 * เฟส 4 Wellness (README 6.46): reading providers, services, hours, bookings and referrals. The server reads with
 * its own key after checking who asks; the database's rules (wellness_listable, book_wellness) decide what is shown
 * and what can be booked.
 */
export interface WProvider {
  id: string; kind: WKind; name: string; headline: string | null; about: string | null; area: string | null; address: string | null; maps_url: string | null;
  venues: Venue[]; licence_no: string | null; licence_expires: string | null; licence_verified_at: string | null; owner_id: string | null;
  fee_pct: number; status: "draft" | "active" | "hidden"; created_at: string; updated_at: string;
}
export interface WService { id: string; provider_id: string; name: string; minutes: number; price_satang: number; active: boolean }
export interface WHoursRow extends Hours { id: string; provider_id: string }
export interface WBooking {
  id: string; provider_id: string; service_id: string; client_id: string; starts_at: string; minutes: number; price_satang: number; fee_pct: number;
  status: "booked" | "done" | "canceled" | "late_cancel" | "no_show"; note: string | null; share_health: boolean; provider_note: string | null;
  private_note?: string | null; canceled_by: string | null; closed_at: string | null; created_at: string;
}
export interface WReferral {
  id: string; client_id: string; from_id: string; provider_id: string; reason: string; share_health: boolean;
  status: "asked" | "sent" | "declined" | "answered" | "closed"; answer: "ok" | "limits" | "rest" | null; answer_note: string | null; answer_until: string | null;
  decided_at: string | null; answered_at: string | null; created_at: string;
}
const P_COLS = "id, kind, name, headline, about, area, address, maps_url, venues, licence_no, licence_expires, licence_verified_at, owner_id, fee_pct, status, created_at, updated_at";
const B_COLS = "id, provider_id, service_id, client_id, starts_at, minutes, price_satang, fee_pct, status, note, share_health, provider_note, canceled_by, closed_at, created_at";
const R_COLS = "id, client_id, from_id, provider_id, reason, share_health, status, answer, answer_note, answer_until, decided_at, answered_at, created_at";
const db = () => createAdminClient();

/** the kinds switched on now */
export async function kindsOn(): Promise<WKind[]> {
  const sw = await getSwitches();
  return W_KINDS.filter((k) => sw[`wellness_${k}`]);
}

/** providers a client can book now (kind on, active, licence fine, a service and hours), with the lowest price */
export async function listedProviders(kinds: WKind[]) {
  if (!kinds.length) return [];
  const { data, error } = await db().from("wellness_providers").select(P_COLS).eq("status", "active").in("kind", kinds).order("name");
  if (error) return [];
  const today = todayISO();
  const ps = ((data ?? []) as WProvider[]).filter((p) => licenceOk(p, today));
  if (!ps.length) return [];
  const ids = ps.map((p) => p.id);
  const [{ data: s }, { data: h }] = await Promise.all([
    db().from("wellness_services").select("provider_id, price_satang").in("provider_id", ids).eq("active", true),
    db().from("wellness_hours").select("provider_id").in("provider_id", ids),
  ]);
  const from = new Map<string, number>();
  for (const x of s ?? []) from.set(x.provider_id as string, Math.min(from.get(x.provider_id as string) ?? Infinity, x.price_satang as number));
  const open = new Set((h ?? []).map((x) => x.provider_id as string));
  return ps.filter((p) => from.has(p.id) && open.has(p.id)).map((p) => ({ ...p, from: from.get(p.id)! }));
}

export async function providerFull(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [{ data: p }, { data: s }, { data: h }] = await Promise.all([
    db().from("wellness_providers").select(P_COLS).eq("id", id).maybeSingle(),
    db().from("wellness_services").select("id, provider_id, name, minutes, price_satang, active").eq("provider_id", id).order("price_satang"),
    db().from("wellness_hours").select("id, provider_id, dow, start_min, end_min").eq("provider_id", id).order("dow").order("start_min"),
  ]);
  if (!p) return null;
  return { p: p as WProvider, services: (s ?? []) as WService[], hours: (h ?? []) as WHoursRow[] };
}

/** booked times of a provider from now on (to leave out of the open times) */
export async function bookedTimes(providerId: string) {
  const { data } = await db().from("wellness_bookings").select("starts_at, minutes").eq("provider_id", providerId).eq("status", "booked").gte("starts_at", new Date(Date.now() - 4 * 3600_000).toISOString());
  return (data ?? []) as { starts_at: string; minutes: number }[];
}

const names = async (ids: string[]) => {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map<string, string>();
  const { data } = await db().from("profiles").select("id, full_name").in("id", uniq);
  return new Map((data ?? []).map((r) => [r.id as string, r.full_name as string]));
};

/** a client's bookings, newest first, with the provider and the service */
export async function clientBookings(clientId: string) {
  const { data, error } = await db().from("wellness_bookings").select(B_COLS).eq("client_id", clientId).order("starts_at", { ascending: false }).limit(60);
  if (error) return [];
  const rows = (data ?? []) as WBooking[];
  const pids = [...new Set(rows.map((b) => b.provider_id))], sids = [...new Set(rows.map((b) => b.service_id))];
  const [{ data: ps }, { data: ss }] = await Promise.all([
    pids.length ? db().from("wellness_providers").select("id, name, kind, address, maps_url").in("id", pids) : Promise.resolve({ data: [] }),
    sids.length ? db().from("wellness_services").select("id, name").in("id", sids) : Promise.resolve({ data: [] }),
  ]);
  const pOf = new Map((ps ?? []).map((p) => [p.id as string, p as { id: string; name: string; kind: WKind; address: string | null; maps_url: string | null }]));
  const sOf = new Map((ss ?? []).map((s) => [s.id as string, s.name as string]));
  return rows.map((b) => ({ ...b, provider: pOf.get(b.provider_id) ?? null, service: sOf.get(b.service_id) ?? "" }));
}

/** the providers this account runs (หน้าผู้ให้บริการ) */
export async function ownedProviders(userId: string) {
  const { data, error } = await db().from("wellness_providers").select(P_COLS).eq("owner_id", userId).order("name");
  return error ? [] : ((data ?? []) as WProvider[]);
}

/** bookings of these providers, with the client's name, the service and the provider's own record */
export async function providerBookings(providerIds: string[], from: string | null, limit = 80) {
  if (!providerIds.length) return [];
  let q = db().from("wellness_bookings").select(`${B_COLS}, private_note`).in("provider_id", providerIds).order("starts_at", { ascending: !!from }).limit(limit);
  if (from) q = q.gte("starts_at", from);
  else q = q.lt("starts_at", new Date().toISOString());
  const { data, error } = await q;
  if (error) return [];
  const rows = (data ?? []) as WBooking[];
  const [n, { data: ss }] = await Promise.all([
    names(rows.map((b) => b.client_id)),
    rows.length ? db().from("wellness_services").select("id, name").in("id", [...new Set(rows.map((b) => b.service_id))]) : Promise.resolve({ data: [] }),
  ]);
  const sOf = new Map((ss ?? []).map((s) => [s.id as string, s.name as string]));
  return rows.map((b) => ({ ...b, client: n.get(b.client_id) ?? "ลูกค้า", service: sOf.get(b.service_id) ?? "" }));
}

/** what a provider may read of a client's health (only when the client shared it, for that booking or a referral) */
export async function sharedHealth(clientId: string) {
  const { data } = await db().from("client_intakes").select("conditions, medications, surgeries, injuries, allergy_other, pregnant").eq("client_id", clientId).maybeSingle();
  if (!data) return null;
  const inj = ((data.injuries ?? []) as { area: InjuryArea; note: string }[]).map((i) => `${INJURY_AREAS[i.area] ?? i.area}${i.note ? `: ${i.note}` : ""}`);
  return {
    injuries: inj,
    conditions: (data.conditions as string | null) ?? null,
    medications: (data.medications as string | null) ?? null,
    surgeries: (data.surgeries as string | null) ?? null,
    allergy: (data.allergy_other as string | null) ?? null,
    pregnant: !!data.pregnant,
  };
}

/** referrals about a client, from a trainer, or to these providers */
export async function referrals(where: { client?: string; from?: string; providers?: string[] }) {
  let q = db().from("wellness_referrals").select(R_COLS).order("created_at", { ascending: false }).limit(60);
  if (where.client) q = q.eq("client_id", where.client);
  if (where.from) q = q.eq("from_id", where.from);
  if (where.providers) {
    if (!where.providers.length) return [];
    q = q.in("provider_id", where.providers).in("status", ["sent", "answered", "closed"]);
  }
  const { data, error } = await q;
  if (error) return [];
  const rows = (data ?? []) as WReferral[];
  const [n, { data: ps }] = await Promise.all([
    names(rows.flatMap((r) => [r.client_id, r.from_id])),
    rows.length ? db().from("wellness_providers").select("id, name, kind").in("id", [...new Set(rows.map((r) => r.provider_id))]) : Promise.resolve({ data: [] }),
  ]);
  const pOf = new Map((ps ?? []).map((p) => [p.id as string, p as { id: string; name: string; kind: WKind }]));
  return rows.map((r) => ({ ...r, client: n.get(r.client_id) ?? "ลูกค้า", trainer: n.get(r.from_id) ?? "เทรนเนอร์", provider: pOf.get(r.provider_id) ?? null }));
}

/** หลังบ้าน: every provider with this month's bookings done and the fee to bill */
export async function adminProviders() {
  const { data, error } = await db().from("wellness_providers").select(P_COLS).order("created_at", { ascending: false }).limit(500);
  if (error) return { rows: [], missing: true };
  const ps = (data ?? []) as WProvider[];
  const month = todayISO().slice(0, 7);
  const { data: bs } = ps.length ? await db().from("wellness_bookings").select("provider_id, status, price_satang, fee_pct").in("provider_id", ps.map((p) => p.id)).gte("starts_at", `${month}-01T00:00:00+07:00`) : { data: [] };
  const n = await names(ps.map((p) => p.owner_id ?? ""));
  return {
    rows: ps.map((p) => ({ ...p, owner: p.owner_id ? n.get(p.owner_id) ?? "-" : null, month: feeTotal(((bs ?? []) as { provider_id: string; status: string; price_satang: number; fee_pct: number }[]).filter((b) => b.provider_id === p.id)) })),
    missing: false,
  };
}

/** a provider's recent bookings for the team */
export async function adminBookings(providerId: string) {
  return providerBookings([providerId], null, 30).then(async (past) => [...(await providerBookings([providerId], new Date().toISOString(), 30)).reverse(), ...past]);
}

// ---------------------------------------------------------------- billing (README 6.47)
export interface WInvoice {
  id: string; no: string; provider_id: string; period_end: string; visits: number; sales_satang: number; fee_satang: number;
  due_on: string; status: InvoiceStatus; issued_at: string; paid_at: string | null; paid_ref: string | null; void_reason: string | null;
}
const I_COLS = "id, no, provider_id, period_end, visits, sales_satang, fee_satang, due_on, status, issued_at, paid_at, paid_ref, void_reason";
const num = (i: WInvoice) => ({ ...i, sales_satang: Number(i.sales_satang), fee_satang: Number(i.fee_satang) });

/** per shop: done visits up to the month's end not billed yet (what an invoice for that month would hold) */
export async function unbilled(ym: string) {
  const end = monthEnd(ym);
  const { data, error } = await db().from("wellness_bookings").select("provider_id, starts_at, price_satang, fee_pct").eq("status", "done").is("invoice_id", null).lt("starts_at", `${end}T23:59:59.999+07:00`).limit(5000);
  if (error) return null;
  const by = new Map<string, { visits: number; sales: number; fee: number; oldest: string }>();
  for (const b of data ?? []) {
    const k = b.provider_id as string, t = by.get(k) ?? { visits: 0, sales: 0, fee: 0, oldest: b.starts_at as string };
    by.set(k, { visits: t.visits + 1, sales: t.sales + (b.price_satang as number), fee: t.fee + feeOf(b as { price_satang: number; fee_pct: number }), oldest: (b.starts_at as string) < t.oldest ? (b.starts_at as string) : t.oldest });
  }
  return by;
}

/** invoices, newest first (all, or one shop's) */
export async function invoices(where: { providers?: string[] } = {}, limit = 200) {
  let q = db().from("wellness_invoices").select(I_COLS).order("period_end", { ascending: false }).order("no", { ascending: false }).limit(limit);
  if (where.providers) {
    if (!where.providers.length) return [];
    q = q.in("provider_id", where.providers);
  }
  const { data, error } = await q;
  return error ? [] : ((data ?? []) as WInvoice[]).map(num);
}

/** one invoice with its shop and its visits (for the printable sheet) */
export async function invoiceFull(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: inv } = await db().from("wellness_invoices").select(I_COLS).eq("id", id).maybeSingle();
  if (!inv) return null;
  const i = num(inv as WInvoice);
  const [{ data: p }, { data: bs }] = await Promise.all([
    db().from("wellness_providers").select("id, name, kind, address, owner_id").eq("id", i.provider_id).maybeSingle(),
    // a void invoice released its visits: show none
    i.status === "void" ? Promise.resolve({ data: [] }) : db().from("wellness_bookings").select("id, service_id, client_id, starts_at, price_satang, fee_pct").eq("invoice_id", id).order("starts_at"),
  ]);
  const rows = (bs ?? []) as { id: string; service_id: string; client_id: string; starts_at: string; price_satang: number; fee_pct: number }[];
  const [n, { data: ss }] = await Promise.all([
    names(rows.map((b) => b.client_id)),
    rows.length ? db().from("wellness_services").select("id, name").in("id", [...new Set(rows.map((b) => b.service_id))]) : Promise.resolve({ data: [] }),
  ]);
  const sOf = new Map((ss ?? []).map((s) => [s.id as string, s.name as string]));
  return {
    i,
    provider: p as { id: string; name: string; kind: WKind; address: string | null; owner_id: string | null } | null,
    // the client's first name only: enough for the shop to match its own records
    visits: rows.map((b) => ({ ...b, client: (n.get(b.client_id) ?? "ลูกค้า").split(" ")[0], service: sOf.get(b.service_id) ?? "", fee: feeOf(b) })),
  };
}
