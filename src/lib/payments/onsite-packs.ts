import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { holdCode, pickCode, priceFor, settleCode } from "@/lib/promo-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { addDays, addMonths, todayISO } from "@/lib/dates";
import { isMember, memberFor, newCode, type GymProduct } from "@/lib/gym";
import { getPricing } from "@/lib/pricing-data";
import { mayOwnPrice, packHold, packSizes, PLAN_TOO_BIG, planAllowed } from "@/lib/pricing";
import { planPricesOf } from "@/lib/onsite-data";
import { effectivePlans } from "@/lib/price-sheet";
import { getSwitches } from "@/lib/switches";
import { loadRank } from "@/lib/rank";
import { packExpiry, packLabel, quote, quoteMonthly, withinRadius, type PackSize, type Quote } from "@/lib/onsite";
import { isShortMapsLink, latLngFromText, metres, resolveMapsLink } from "@/lib/geo";
import { notify } from "@/lib/notify-onsite";
import { activeProviderId, getProvider, mockAllowed } from "./index";
import type { PaymentEvent } from "./types";
import { quoteOrder, settleOrder } from "@/lib/hybrid";

export const ONSITE_OFF = "เทรนเนอร์ที่ยิมยังไม่เปิดให้บริการ";

export interface OfferView {
  /** `sessions`: sessions in a pack, or months for a monthly plan (README 6.34) */
  id: string; mode: "gym" | "mobile"; kind: "pack" | "monthly"; sessions: number; note: string | null; expires_at: string; closed_at: string | null; client_id: string | null;
  trainer: { id: string; full_name: string; approved_at: string | null; suspended_at: string | null };
  /** null for training at the client's place */
  gym: { id: string; name: string; area: string | null; partner: boolean; paused: boolean; venue_fee_satang: number; trainer_policy: string; status: string } | null;
  mobile: { area: string | null; lat: number; lng: number; radiusKm: number; fee: number } | null;
  ready: boolean;
}
export interface Place { label: string; address: string; map: string; at: { lat: number; lng: number } | null }

/** an offer with what's needed to price and sell it (server key: the client isn't related to the trainer yet) */
export async function loadOffer(id: string): Promise<OfferView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = createAdminClient();
  const cols = (monthly: boolean) =>
    `id, mode, ${monthly ? "kind, " : ""}sessions, note, expires_at, closed_at, client_id, trainer:profiles!session_offers_trainer_id_fkey(id, full_name, approved_at, suspended_at), gym:gyms(id, name, area, partner, paused, venue_fee_satang, trainer_policy, status)`;
  let res = await db.from("session_offers").select(cols(true)).eq("id", id).maybeSingle();
  // before 20261203000000_monthly_unlimited.sql is run: packs only
  if (res.error) res = await db.from("session_offers").select(cols(false)).eq("id", id).maybeSingle();
  const o = res.data as unknown as (Omit<OfferView, "trainer" | "gym" | "mobile" | "ready"> & { kind?: string; trainer: unknown; gym: unknown }) | null;
  if (!o) return null;
  const trainer = (Array.isArray(o.trainer) ? o.trainer[0] : o.trainer) as OfferView["trainer"];
  const gym = ((Array.isArray(o.gym) ? o.gym[0] : o.gym) ?? null) as OfferView["gym"];
  const { data: prof } = await db.from("onsite_profiles").select("id_status, mobile_on, mobile_area, mobile_lat, mobile_lng, mobile_radius_km, mobile_fee_satang").eq("trainer_id", trainer.id).maybeSingle();
  const mobile = prof?.mobile_on && prof.mobile_lat != null && prof.mobile_lng != null && prof.mobile_radius_km != null
    ? { area: prof.mobile_area as string | null, lat: prof.mobile_lat as number, lng: prof.mobile_lng as number, radiusKm: prof.mobile_radius_km as number, fee: (prof.mobile_fee_satang as number | null) ?? 0 }
    : null;
  const placeOk = o.mode === "mobile" ? !!mobile : !!gym && gym.status === "active" && gym.trainer_policy !== "closed";
  const ready = !!trainer.approved_at && !trainer.suspended_at && prof?.id_status === "verified" && placeOk;
  return { ...o, kind: o.kind === "monthly" ? "monthly" : "pack", trainer, gym: gym ?? null, mobile, ready };
}

/** a quote with what campaigns and partner codes did to the trainer's part (list = before both) */
export type PromoQuote = Quote & { list: number; pct: number; subsidy: number; campaignId: string | null; campaignTitle: string | null; off: number; codeId: string | null };

/** the price of an offer for this client, worked out now (rank, prices, the gym's day pass or membership, a campaign
 *  the trainer joined and the client's best partner code, as they are today); `error` when it can't be sold now (a
 *  monthly plan the admin no longer sells, or a partner gym that sells no membership in the app) */
export async function quoteOffer(offer: OfferView, clientId: string): Promise<PromoQuote | { error: string }> {
  const base = await baseQuote(offer, clientId);
  if ("error" in base) return base;
  const priced = await priceFor({ trainer: offer.trainer.id }, "pack", base.price);
  const code = await pickCode(clientId, "pack", priced.price);
  const price = priced.price - (code?.off ?? 0);
  return {
    ...base, price, total: price + base.venue + base.travel, perSession: Math.round(price / base.sessions),
    list: base.price, pct: priced.pct, subsidy: priced.subsidy, campaignId: priced.campaignId, campaignTitle: priced.campaignTitle, off: code?.off ?? 0, codeId: code?.claim.id ?? null,
  };
}
async function baseQuote(offer: OfferView, clientId: string): Promise<Quote | { error: string }> {
  const db = createAdminClient();
  const [cfg, standing, { data: prof }, { count: trials }] = await Promise.all([
    getPricing(),
    loadRank(db, offer.trainer.id, "onsite"),
    db.from("onsite_profiles").select("own_rate, own_trial, admin_rate, admin_trial, own_monthly, admin_monthly").eq("trainer_id", offer.trainer.id).maybeSingle(),
    db.from("session_packs").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("trainer_id", offer.trainer.id).eq("kind", "trial").eq("status", "paid"),
  ]);
  // the trainer's price for each pack, approved or their own (README 6.37)
  const packPrices = async () => effectivePlans((await planPricesOf(offer.trainer.id)).get(offer.trainer.id) ?? new Map(), mayOwnPrice(cfg, standing.rank));
  // the biggest pack this trainer's rank may sell today (README 6.35)
  if (!planAllowed(cfg, standing.rank, offer.kind === "monthly" ? { kind: "monthly", months: offer.sessions } : { kind: "pack", sessions: offer.sessions })) return { error: PLAN_TOO_BIG };
  const entry = await gymEntry(offer.gym, clientId);
  if (offer.kind === "monthly") {
    if (offer.mode !== "gym" || !offer.gym) return { error: "แพ็กเหมาเดือนมีเฉพาะเทรนที่ยิม" };
    // at a partner gym the client becomes its member for the months, at the gym's own price (README 6.39)
    const member = entry.member ? { price: 0 } : await gymMembership(offer.gym, offer.sessions);
    if (member == null) return { error: `${offer.gym.name} ยังไม่ขายสมาชิกในแอป จึงยังซื้อแพ็กเหมาที่ยิมนี้ไม่ได้` };
    const q = quoteMonthly(cfg, standing.rank, (prof?.own_monthly as number | null) ?? null, (prof?.admin_monthly as number | null) ?? null, offer.sessions, member.price, (await packPrices()).get(`m${offer.sessions}`));
    return q ?? { error: `ตอนนี้ไม่มีแพ็กเหมา ${offer.sessions} เดือนแล้ว ขอลิงก์ใหม่จากเทรนเนอร์` };
  }
  // a size the admin no longer sells (README 6.36): an old link can't be paid
  if (!packSizes(cfg).includes(offer.sessions)) return { error: `ตอนนี้ไม่มีแพ็ก ${offer.sessions} ครั้งแล้ว ขอลิงก์ใหม่จากเทรนเนอร์` };
  const own = prof?.own_rate != null ? { rate: prof.own_rate as number, trial: prof.own_trial as number } : null;
  const special = prof?.admin_rate != null ? { rate: prof.admin_rate as number, trial: prof.admin_trial as number } : null;
  // the gym's day pass a session (the same price anyone pays), none for its members (README 6.39)
  const venue = offer.mode === "gym" ? entry.dayPass : 0;
  const travel = offer.mode === "mobile" ? (offer.mobile?.fee ?? 0) : 0;
  return quote(cfg, standing.rank, own, special, offer.sessions as PackSize, (trials ?? 0) > 0, venue, travel, await packPrices());
}

/** a partner gym in the app: its day pass for this client (0 for its members), and whether they are a member today */
async function gymEntry(gym: OfferView["gym"], clientId: string): Promise<{ dayPass: number; member: boolean }> {
  if (!gym?.partner || gym.paused) return { dayPass: 0, member: false };
  const { data } = await createAdminClient().from("gym_orders").select("kind, status, starts_on, ends_on").eq("gym_id", gym.id).eq("buyer_id", clientId).eq("kind", "member").eq("status", "paid").gte("ends_on", todayISO());
  const member = isMember((data ?? []) as Parameters<typeof isMember>[0], todayISO());
  return { dayPass: member ? 0 : gym.venue_fee_satang, member };
}
/** a partner gym's membership for a monthly plan's months (null: it sells none); 0 at a gym outside the app */
async function gymMembership(gym: NonNullable<OfferView["gym"]>, months: number) {
  if (!gym.partner || gym.paused) return { price: 0 };
  const { data } = await createAdminClient().from("gym_products").select("id, kind, name, price_satang, days, active").eq("gym_id", gym.id).eq("kind", "member").eq("active", true);
  return memberFor((data ?? []) as Pick<GymProduct, "id" | "kind" | "name" | "price_satang" | "days" | "active">[], months);
}

/**
 * The client pays an offer: a pending pack row is the payment (its own id goes to the gateway as the reference).
 * Every rule is checked here: switch, offer still open and for this client, trainer verified and active, price now.
 */
export async function startPackCheckout({ clientId, email, offerId, place }: { clientId: string; email?: string; offerId: string; place?: Place | null }) {
  if (!(await getSwitches()).onsite) throw new Error(ONSITE_OFF);
  const offer = await loadOffer(offerId);
  if (!offer || offer.closed_at || Date.parse(offer.expires_at) < Date.now()) throw new Error("ข้อเสนอนี้หมดอายุหรือปิดแล้ว ขอลิงก์ใหม่จากเทรนเนอร์");
  if (offer.client_id && offer.client_id !== clientId) throw new Error("ข้อเสนอนี้สำหรับลูกค้าคนอื่น");
  if (!offer.ready) throw new Error("ตอนนี้เทรนเนอร์คนนี้ยังรับลูกค้าที่ยิมไม่ได้");
  if (offer.trainer.id === clientId) throw new Error("ซื้อแพ็กของตัวเองไม่ได้");
  // at the client's place: where, and within the trainer's radius
  let at: { label: string; address: string; lat: number; lng: number } | null = null;
  if (offer.mode === "mobile") {
    if (!place || place.label.length < 2 || place.address.length < 5) throw new Error("ใส่ชื่อสถานที่และที่อยู่สำหรับเทรน");
    // a short share link (maps.app.goo.gl) is followed on the server to read the position
    if (!place.at && isShortMapsLink(place.map)) {
      const full = await resolveMapsLink(place.map);
      place = { ...place, at: full ? latLngFromText(full) : null };
    }
    if (!place.at) throw new Error("วางลิงก์ Google Maps หรือพิกัดของสถานที่ เพื่อเช็คระยะ");
    const away = metres(place.at, { lat: offer.mobile!.lat, lng: offer.mobile!.lng });
    if (!withinRadius(away, offer.mobile!)) throw new Error(`ไกลเกินพื้นที่ที่เทรนเนอร์รับ (${(away / 1000).toFixed(1)} กม. รับไม่เกิน ${offer.mobile!.radiusKm} กม.)`);
    at = { label: place.label.slice(0, 80), address: place.address.slice(0, 300), lat: place.at.lat, lng: place.at.lng };
  }
  const q = await quoteOffer(offer, clientId);
  if ("error" in q) throw new Error(q.error);
  if (q.total < 100) throw new Error("ราคาไม่ถูกต้อง ติดต่อผู้ดูแล"); // no free trials: prices start at ฿1
  const providerId = activeProviderId();
  if (providerId === "mock" && !mockAllowed()) throw new Error("ยังไม่ได้ตั้งค่าระบบชำระเงิน");

  const db = createAdminClient();
  // the partner code is kept for this checkout; if another checkout took it a moment ago, the price goes back up
  const id = randomUUID();
  if (q.codeId && !(await holdCode(q.codeId, id))) Object.assign(q, { price: q.price + q.off, total: q.total + q.off, off: 0, codeId: null });
  const { data: pack, error } = await db
    .from("session_packs")
    .insert({
      id, client_id: clientId, trainer_id: offer.trainer.id, gym_id: offer.gym?.id ?? null, mode: offer.mode, offer_id: offer.id, kind: q.kind, sessions: q.sessions,
      price_satang: q.price, venue_fee_satang: q.venue / q.sessions, travel_fee_satang: q.travel / q.sessions, total_satang: q.total, provider: providerId,
      ...(q.member ? { member_fee_satang: q.member } : {}),
      list_satang: q.pct || q.off ? q.list : null, discount_pct: q.pct || null, campaign_id: q.campaignId, subsidy_satang: q.subsidy, voucher_claim_id: q.codeId, voucher_off_satang: q.off,
      ...(at ? { place_label: at.label, place_address: at.address, place_lat: at.lat, place_lng: at.lng } : {}),
    })
    .select("id")
    .single();
  if (error || !pack) {
    if (q.codeId) await settleCode(id, "pack", false);
    throw new Error(error?.message ?? "สร้างรายการไม่สำเร็จ");
  }
  // สมาชิกเทรนเนอร์ V2 (README 6.70; nothing while the switch is off): a pack bought in the app is a marketplace purchase
  // unless the pair already has an origin or a paid past; the fee base is the trainer's part (price + subsidy + code)
  await quoteOrder({ kind: "session_pack", orderId: pack.id, trainerId: offer.trainer.id, clientId, baseSatang: q.price + q.subsidy + q.off, trial: q.kind === "trial", marketplace: true })
    .catch((e) => console.error("[hybrid] pack checkout", e));
  const back = `${siteUrl()}/client/onsite`;
  const checkout = await getProvider(providerId)!.createCheckout({
    paymentId: pack.id,
    amountSatang: q.total,
    description: `ฟิตเป้า เทรนกับ ${offer.trainer.full_name} ${packLabel(q)} ${offer.gym ? `ที่ ${offer.gym.name}` : "นอกยิม"}`,
    customerEmail: email,
    successUrl: `${back}?status=success`,
    cancelUrl: `${back}?status=canceled`,
    mockPath: `/pay/pack/${pack.id}`,
  });
  await db.from("session_packs").update({ provider_ref: checkout.providerRef }).eq("id", pack.id);
  return checkout.redirectUrl;
}

/**
 * A gateway result for a pack (after coaching payments and gym orders didn't match). Idempotent. Paid → the
 * trainer's fee and hold come from their rank on the ที่ยิม table (or their special terms), the gym's from the gym
 * table; the pack runs from today; a one-person offer closes.
 */
export async function applySessionPackEvent(event: PaymentEvent): Promise<"applied" | "ignored"> {
  const db = createAdminClient();
  let q = db.from("session_packs").select("id, client_id, trainer_id, offer_id, kind, sessions, total_satang, voucher_off_satang, currency, provider_ref, status, client:profiles!session_packs_client_id_fkey(full_name)").eq("provider", event.provider);
  q = event.paymentId ? q.eq("id", event.paymentId) : q.eq("provider_ref", event.providerRef ?? "");
  const { data: k } = await q.maybeSingle();
  if (!k || k.status !== "pending") return "ignored";
  const mismatch =
    (event.paymentId && event.providerRef && k.provider_ref && event.providerRef !== k.provider_ref) ||
    (event.status === "succeeded" && event.amountSatang != null && event.amountSatang !== k.total_satang) ||
    (event.status === "succeeded" && event.currency != null && event.currency.toUpperCase() !== String(k.currency).toUpperCase());
  if (mismatch) {
    console.error(`[onsite] pack ${k.id} does not match the gateway event (ref ${event.providerRef}, ${event.amountSatang} ${event.currency}) — left pending for review`);
    return "ignored";
  }
  if (event.status === "failed") {
    const { data } = await db.from("session_packs").update({ status: "failed", raw_event: event.raw as object }).eq("id", k.id).eq("status", "pending").select("id");
    if (data?.length) await settleCode(k.id, "pack", false);
    return data?.length ? "applied" : "ignored";
  }
  const [standing, cfg] = await Promise.all([loadRank(db, k.trainer_id, "onsite"), getPricing()]);
  // the Hybrid quote bound at checkout decides the fee (README 6.70); no quote / legacy: the rank fee as before
  // (read on its own: before 20261221000000 that column doesn't exist and the pack must still be paid)
  const { data: qrow } = await db.from("session_packs").select("quote_id").eq("id", k.id).maybeSingle();
  const v2 = await settleOrder(k.id, (qrow as { quote_id?: string | null } | null)?.quote_id, k.trainer_id);
  const fee = v2.kind === "v2" ? { fee_pct: v2.feePct, held_for_review: v2.held } : { fee_pct: standing.feePct };
  const today = todayISO();
  const { data: claimed } = await db
    .from("session_packs")
    .update({
      status: "paid", paid_at: new Date().toISOString(), raw_event: event.raw as object,
      // the money waits at least the days the client may still change their mind (README 6.35)
      ...fee, hold_days: packHold(cfg, standing.holdDays), gym_fee_pct: cfg.gym.feePct, gym_hold_days: packHold(cfg, cfg.gym.holdDays),
      expires_on: packExpiry(cfg, k, today),
    })
    .eq("id", k.id)
    .eq("status", "pending")
    .select("id");
  if (!claimed?.length) return "ignored";
  if (k.voucher_off_satang) await settleCode(k.id, "pack", true, k.voucher_off_satang as number);
  await issueMembership(k.id, today, cfg);
  if (k.offer_id) await db.from("session_offers").update({ closed_at: new Date().toISOString() }).eq("id", k.offer_id).not("client_id", "is", null);
  const who = ((Array.isArray(k.client) ? k.client[0] : k.client) as { full_name: string } | null)?.full_name || "ลูกค้า";
  notify(
    { userId: k.trainer_id, kind: "sold", title: `${who} ซื้อ${packLabel(k)}แล้ว`, body: k.kind === "monthly" ? "ลูกค้านัดได้ทุกวัน วันละ 1 ครั้งจนครบเดือน" : "นัดเวลาให้ลูกค้าได้เลย หรือรอลูกค้านัดเอง", link: "/trainer/onsite", key: `onsite-sold:${k.id}:t` },
    { userId: k.client_id, kind: "paid", title: "ชำระเงินแพ็กเทรนสำเร็จ", body: "เลือกเวลานัดเทรนได้ในแอป", link: "/client/onsite", key: `onsite-sold:${k.id}:c` },
  );
  return "applied";
}

/** back from the gateway before the webhook: ask it directly about this client's recent pending packs */
export async function confirmReturnedPacks(clientId: string): Promise<boolean> {
  const provider = getProvider();
  if (!provider?.lookup) return false;
  const { data } = await createAdminClient()
    .from("session_packs")
    .select("id, provider_ref")
    .eq("client_id", clientId)
    .eq("provider", provider.id)
    .eq("status", "pending")
    .not("provider_ref", "is", null)
    .gt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(3);
  let waiting = false;
  for (const [i, row] of (data ?? []).entries()) {
    let settled = false;
    try {
      const event = await provider.lookup(row.provider_ref as string);
      if (event) settled = (await applySessionPackEvent(event)) === "applied" || event.status !== "succeeded";
    } catch (e) {
      console.error(`[onsite] lookup ${provider.id} ${row.id}`, e);
    }
    if (i === 0 && !settled) waiting = true;
  }
  return waiting;
}

/**
 * A monthly plan at a partner gym comes with the gym's membership (README 6.39): once the plan is paid the client gets
 * a real membership order — a card the counter scans, the gym's money like any membership (the platform fee and the
 * pack's hold, so it waits through the days the client may still change their mind). Idempotent: one per pack.
 */
async function issueMembership(packId: string, today: string, cfg: Awaited<ReturnType<typeof getPricing>>) {
  const db = createAdminClient();
  const { data: k, error } = await db.from("session_packs").select("id, client_id, gym_id, sessions, member_fee_satang, member_order_id").eq("id", packId).maybeSingle();
  if (error || !k || !k.gym_id || !(Number(k.member_fee_satang) > 0) || k.member_order_id) return;
  const ends = addDays(addMonths(today, k.sessions as number), -1);
  const { data: prod } = await db.from("gym_products").select("id, kind, name, price_satang, days, active").eq("gym_id", k.gym_id).eq("kind", "member");
  const m = memberFor((prod ?? []) as Pick<GymProduct, "id" | "kind" | "name" | "price_satang" | "days" | "active">[], k.sessions as number);
  for (let i = 0; i < 3; i++) {
    const { data: o, error: e } = await db.from("gym_orders").insert({
      gym_id: k.gym_id, product_id: m?.productId ?? null, buyer_id: k.client_id, kind: "member", name: `สมาชิก ${k.sessions} เดือน (เหมาเทรน)`,
      price_satang: k.member_fee_satang, days: Math.min(400, Math.round((Date.parse(ends) - Date.parse(today)) / 86_400_000) + 1),
      provider: "onsite_pack", provider_ref: k.id, code: newCode(randomInt), status: "paid", paid_at: new Date().toISOString(),
      fee_pct: cfg.gym.feePct, hold_days: packHold(cfg, cfg.gym.holdDays), starts_on: today, ends_on: ends,
    }).select("id").single();
    if (o) { await db.from("session_packs").update({ member_order_id: o.id }).eq("id", k.id); return; }
    if (e && !/code/.test(e.message)) { console.error(`[onsite] membership for pack ${k.id}: ${e.message}`); return; }
  }
}
