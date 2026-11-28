import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseUrl } from "@/lib/env";
import { getSwitches } from "@/lib/switches";
import { bangkok } from "@/lib/onsite";
import { adRunning, bestVoucher, campaignPrice, pickAds, voucherLive, type AdRow, type CampaignRow, type Item, type Priced, type VoucherRow } from "@/lib/promo";

/** Campaigns, partner codes and ads as the server reads them (clients read only their own rows directly). */
const one = <T,>(v: T | T[] | null | undefined) => ((Array.isArray(v) ? v[0] : v) ?? null) as T | null;
export const today = () => bangkok(Date.now()).date;
/** a picture in the public promo bucket (campaign banners, partner logos) */
export const promoUrl = (path: string | null | undefined) => (path ? `${supabaseUrl().replace(/\/$/, "")}/storage/v1/object/public/promo/${path}` : null);

export interface Partner { id: string; name: string; kind: "brand" | "bank" | "clinic" | "other"; color: string; logo_path: string | null; active: boolean; /** the admin's sponsor graphic for the home (README 6.54) */ sponsor_path?: string | null }
export async function partners(all = false): Promise<Partner[]> {
  let q = createAdminClient().from("promo_partners").select("id, name, kind, color, logo_path, active, sponsor_path").order("name");
  if (!all) q = q.eq("active", true);
  return ((await q).data ?? []) as Partner[];
}

// ---------------------------------------------------------------- campaigns
const CAMP_COLS = "id, title, subtitle, starts_on, ends_on, min_pct, max_pct, covers, festival, platform_pct, banner_path, partner_id, tone1, tone2, active";
/** campaigns running now or starting within 60 days (clients see "เร็วๆ นี้"), newest end first */
export async function openCampaigns(o: { all?: boolean } = {}): Promise<CampaignRow[]> {
  let q = createAdminClient().from("campaigns").select(CAMP_COLS).order("starts_on");
  if (!o.all) q = q.eq("active", true).gte("ends_on", today());
  return ((await q).data ?? []) as CampaignRow[];
}
/** each seller's joins to campaigns that haven't ended */
export async function joinsOf(who: { gyms?: string[]; trainers?: string[] }) {
  const out = new Map<string, { id: string; pct: number; campaign: CampaignRow }[]>();
  const db = createAdminClient();
  const rows: { gym_id: string | null; trainer_id: string | null; id: string; pct: number; campaign: unknown }[] = [];
  const sel = `id, pct, gym_id, trainer_id, campaign:campaigns(${CAMP_COLS})`;
  if (who.gyms?.length) rows.push(...(((await db.from("campaign_joins").select(sel).in("gym_id", who.gyms)).data ?? []) as typeof rows));
  if (who.trainers?.length) rows.push(...(((await db.from("campaign_joins").select(sel).in("trainer_id", who.trainers)).data ?? []) as typeof rows));
  for (const r of rows) {
    const c = one(r.campaign as CampaignRow | null);
    if (!c || !c.active || c.ends_on < today()) continue;
    const k = (r.gym_id ?? r.trainer_id)!;
    out.set(k, [...(out.get(k) ?? []), { id: r.id, pct: r.pct, campaign: c }]);
  }
  return out;
}
/** a seller's price for an item now (no campaigns while the ads switch is off) */
export async function priceFor(owner: { gym?: string; trainer?: string }, item: Item | null, list: number): Promise<Priced> {
  const none: Priced = { list, price: list, pct: 0, subsidy: 0, campaignId: null, campaignTitle: null };
  if (!item || !(await getSwitches()).ads) return none;
  const joins = await joinsOf(owner.gym ? { gyms: [owner.gym] } : { trainers: [owner.trainer!] });
  return campaignPrice(list, item, joins.get((owner.gym ?? owner.trainer)!) ?? [], today());
}
/** the best campaign % each seller gives on an item now (badges on lists) */
export async function campaignBadges(who: { gyms?: string[]; trainers?: string[] }, item: Item): Promise<Map<string, { pct: number; title: string }>> {
  const out = new Map<string, { pct: number; title: string }>();
  if (!(await getSwitches()).ads) return out;
  const joins = await joinsOf(who);
  for (const [k, js] of joins) {
    const p = campaignPrice(100000, item, js, today());
    if (p.pct) out.set(k, { pct: p.pct, title: p.campaignTitle! });
  }
  return out;
}

// ---------------------------------------------------------------- partner codes
const V_COLS = "id, partner_id, kind, value, max_off, min_spend, use_at, applies_to, detail, quota, starts_on, ends_on, active";
export interface CodeRow { id: string; voucher: VoucherRow & { code: string | null }; partner: Partner | null; used_at: string | null; held_by: string | null; held_until: string | null; source: string }
/** a client's collected codes (with the shop code for partner codes: they collected it) */
export async function myCodes(clientId: string): Promise<CodeRow[]> {
  const { data } = await createAdminClient().from("voucher_claims").select(`id, used_at, held_by, held_until, source, voucher:vouchers(${V_COLS}, code, partner:promo_partners(id, name, kind, color, logo_path, active))`).eq("client_id", clientId).order("created_at", { ascending: false }).limit(100);
  return (data ?? []).map((r) => {
    const v = one(r.voucher as unknown as (VoucherRow & { code: string | null; partner: unknown }) | null)!;
    return { id: r.id as string, used_at: r.used_at as string | null, held_by: r.held_by as string | null, held_until: r.held_until as string | null, source: r.source as string, voucher: v, partner: one(v?.partner as Partner | null) };
  }).filter((r) => r.voucher);
}
/** codes on offer now, with how many are left and whether this client has one */
export async function codesOnOffer(clientId: string) {
  const db = createAdminClient();
  const [{ data: vs }, ps, mine] = await Promise.all([db.from("vouchers").select(V_COLS).eq("active", true).lte("starts_on", today()).gte("ends_on", today()).order("ends_on"), partners(), myCodes(clientId)]);
  const ids = (vs ?? []).map((v) => v.id as string);
  const { data: counts } = ids.length ? await db.from("voucher_claims").select("voucher_id").in("voucher_id", ids).limit(100000) : { data: [] };
  return ((vs ?? []) as VoucherRow[])
    .map((v) => ({ v, partner: ps.find((p) => p.id === v.partner_id) ?? null, taken: (counts ?? []).filter((c) => c.voucher_id === v.id).length, mine: mine.find((m) => m.voucher.id === v.id) ?? null }))
    .filter((x) => x.partner);
}
/** the best collected in-app code for this purchase, not used and not held by another checkout */
export async function pickCode(clientId: string, item: Item, price: number) {
  if (!(await getSwitches()).ads) return null;
  const now = Date.now();
  const free = (await myCodes(clientId)).filter((c) => !c.used_at && (!c.held_until || Date.parse(c.held_until) < now) && c.partner?.active);
  return bestVoucher(free, item, price, today());
}
/**
 * keep a code for a pending checkout (false if another checkout took it first). The hold lasts as long as the payment
 * link can still be paid (Beam / Omise / Stripe links live 24 hours) plus an hour: a shorter hold let a second checkout
 * take the same code while the first link could still be paid at the discounted price (README 6.52). A checkout that
 * fails or expires frees the code at once (settleCode).
 */
export const CODE_HOLD_MS = 25 * 3600_000;
export async function holdCode(claimId: string, orderId: string) {
  const db = createAdminClient();
  const until = new Date(Date.now() + CODE_HOLD_MS).toISOString();
  const { data } = await db.from("voucher_claims").update({ held_by: orderId, held_until: until }).eq("id", claimId).is("used_at", null).or(`held_until.is.null,held_until.lt.${new Date().toISOString()}`).select("id");
  return !!data?.length;
}
/** the checkout finished: paid → the code is used on it; failed → free again */
export async function settleCode(orderId: string, kind: "gym_order" | "pack", paid: boolean, off = 0) {
  const db = createAdminClient();
  if (paid) {
    const { data } = await db.from("voucher_claims").update({ used_at: new Date().toISOString(), used_kind: kind, used_id: orderId, off_satang: off, held_until: null }).eq("held_by", orderId).is("used_at", null).select("id");
    // paid at the discounted price but the code isn't held by this order any more: someone should look (the partner isn't billed for it)
    if (off > 0 && !data?.length) console.error(`[promo] ${kind} ${orderId} was paid with a ${off} satang code discount, but no code is held by it — check the partner bill`);
  }
  else await db.from("voucher_claims").update({ held_by: null, held_until: null }).eq("held_by", orderId).is("used_at", null);
}
/** what each partner owes for its in-app codes used (by month) */
export async function partnerBills() {
  const { data } = await createAdminClient().from("voucher_claims").select("off_satang, used_at, voucher:vouchers(partner_id)").not("used_at", "is", null).limit(100000);
  const out = new Map<string, { month: string; uses: number; total: number }[]>();
  for (const r of data ?? []) {
    const pid = one(r.voucher as unknown as { partner_id: string } | null)?.partner_id;
    if (!pid || !r.off_satang) continue;
    const month = bangkok(r.used_at as string).date.slice(0, 7);
    const rows = out.get(pid) ?? [];
    const row = rows.find((x) => x.month === month) ?? (rows.push({ month, uses: 0, total: 0 }), rows[rows.length - 1]);
    row.uses += 1;
    row.total += r.off_satang as number;
    out.set(pid, rows);
  }
  return out;
}
export { voucherLive };

// ---------------------------------------------------------------- ads
export const AD_COLS = "id, gym_id, trainer_id, placement, headline, body, cta, tone, goals, daily_satang, days, amount_satang, status, held, hold_note, flags, note, note_at, edited_at, starts_on, ends_on, paid_at, reviewed_at, created_at, image_path, image_pending, image_by, image_sent_at, image_note";
export type AdView = AdRow & { owner: string; href: string };
/**
 * ads to show a client in a placement (running, owner still eligible, their goal); views are counted after the response.
 * `owners`: only ads of these trainers/gyms — the ones in the list the client is looking at (README 6.43)
 */
export async function adsFor(placement: "home" | "search", clientId: string, n = 2, only?: "gym" | "trainer", owners?: string[]): Promise<AdView[]> {
  if (owners && !owners.length) return [];
  if (!(await getSwitches()).ads) return [];
  const db = createAdminClient();
  const t = today();
  let q = db.from("ads").select(`${AD_COLS}, gym:gyms(name, status, partner, paused), trainer:profiles!ads_trainer_id_fkey(full_name, suspended_at)`).eq("placement", placement).eq("status", "active").lte("starts_on", t).gte("ends_on", t).limit(50);
  if (only === "gym") q = q.not("gym_id", "is", null);
  if (only === "trainer") q = q.not("trainer_id", "is", null);
  const [{ data }, { data: intake }, { data: pref }] = await Promise.all([q, db.from("client_intakes").select("goal").eq("client_id", clientId).maybeSingle(), db.from("ad_prefs").select("use_goal").eq("client_id", clientId).maybeSingle()]);
  const live = (data ?? []).filter((a) => {
    const g = one(a.gym as unknown as { status: string; partner: boolean; paused: boolean } | null);
    const tr = one(a.trainer as unknown as { suspended_at: string | null } | null);
    if (owners && !owners.includes((a.gym_id ?? a.trainer_id) as string)) return false;
    return a.gym_id ? g?.status === "active" && g.partner && !g.paused : !!tr && !tr.suspended_at;
  });
  // the client's goal picks goal-targeted ads unless they turned that off (then they see only ads for everyone)
  const goal = pref?.use_goal === false ? null : ((intake?.goal as string | null) ?? null);
  const shown = pickAds(live as unknown as AdRow[], placement, goal, t, n).map((a) => {
    const r = live.find((x) => x.id === a.id)!;
    return { ...a, owner: (a.gym_id ? one(r.gym as unknown as { name: string } | null)?.name : one(r.trainer as unknown as { full_name: string } | null)?.full_name) ?? "", href: `/go/ad/${a.id}` };
  });
  if (shown.length) {
    const run = () => Promise.all(shown.map((a) => db.rpc("ad_count", { p_ad: a.id, p_click: false }))).catch(() => undefined);
    try { after(run); } catch { void run(); }
  }
  return shown;
}
/** where an ad leads */
export const adTarget = (a: Pick<AdRow, "gym_id" | "trainer_id">) => (a.gym_id ? `/client/gyms/${a.gym_id}` : `/client/find/${a.trainer_id}`);
export async function adStats(ids: string[]) {
  const out = new Map<string, { views: number; clicks: number }>();
  if (!ids.length) return out;
  const { data } = await createAdminClient().from("ad_stats").select("ad_id, views, clicks").in("ad_id", ids).limit(10000);
  for (const r of data ?? []) {
    const s = out.get(r.ad_id as string) ?? { views: 0, clicks: 0 };
    out.set(r.ad_id as string, { views: s.views + (r.views as number), clicks: s.clicks + (r.clicks as number) });
  }
  return out;
}
export async function adsOf(owner: { gym?: string; trainer?: string }) {
  let q = createAdminClient().from("ads").select(AD_COLS).order("created_at", { ascending: false }).limit(50);
  q = owner.gym ? q.eq("gym_id", owner.gym) : q.eq("trainer_id", owner.trainer!);
  const ads = ((await q).data ?? []) as (AdRow & { flags: string[]; note: string | null; note_at: string | null; held: boolean | null; hold_note: string | null; edited_at: string | null; paid_at: string | null; created_at: string })[];
  const stats = await adStats(ads.map((a) => a.id));
  return ads.map((a) => ({ ...a, stats: stats.get(a.id) ?? { views: 0, clicks: 0 }, running: adRunning(a, today()) }));
}

/** may this seller join campaigns and buy ads? partner gyms selling in the app; trainers verified for onsite */
export async function eligible(owner: { gym?: string; trainer?: string }): Promise<string | null> {
  const db = createAdminClient();
  if (owner.gym) {
    const { data: g } = await db.from("gyms").select("status, partner, paused").eq("id", owner.gym).maybeSingle();
    return g?.status === "active" && g.partner && !g.paused ? null : "ยิมต้องเปิดขายในแอปอยู่ (ยิมพาร์ทเนอร์)";
  }
  const [{ data: p }, { data: t }] = await Promise.all([
    db.from("onsite_profiles").select("id_status").eq("trainer_id", owner.trainer!).maybeSingle(),
    db.from("profiles").select("approved_at, suspended_at").eq("id", owner.trainer!).maybeSingle(),
  ]);
  return p?.id_status === "verified" && t?.approved_at && !t.suspended_at ? null : "ต้องยืนยันตัวตนเทรนที่ยิมผ่านก่อน";
}
