import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { bankKey, payoutProvider } from "@/lib/payouts";
import { unseal } from "@/lib/payouts/seal";
import { notify } from "@/lib/notify-onsite";
import { loadRank, RANKS, type Rank } from "@/lib/rank";
import { getPricing } from "@/lib/pricing-data";
import { priceAskStillOk, type PriceAsk } from "@/lib/pricing";
import { formatTHB } from "@/lib/format";
import { onlineAskStillOk, type OnlinePriceAsk } from "@/lib/coach-prices";
import type { Package } from "@/types/db";
import { reviewStatsFor } from "@/lib/review-data";
import type { ReviewStats } from "@/lib/reviews";
import { one } from "@/lib/one";
import {
  applyChanges, droppedCertFiles, pageFromApplication, publicCerts, splitList,
  type CertFile, type CoachCert, type CoachPage, type ProfileChanges,
} from "@/lib/coach";

/**
 * Trainer profiles on the server: the page row, the admin's decisions and the public coach page.
 * Everything here uses the secret key; callers check who is asking first (requireAdmin / requireRole).
 */
type Db = ReturnType<typeof createAdminClient>;
const KYC = "kyc-docs";
const PHOTOS = "coach-photos";

export const photoUrl = (db: Db, p: string | null | undefined) => (p ? db.storage.from(PHOTOS).getPublicUrl(p).data.publicUrl : null);

/** the page as it is now (falls back to the application for a trainer approved without one) */
export async function loadCoachPage(db: Db, trainerId: string): Promise<CoachPage | null> {
  const [prof, row, app] = await Promise.all([
    db.from("profiles").select("full_name").eq("id", trainerId).maybeSingle(),
    db.from("coach_profiles").select("photo_path, headline, about, experience_years, specialties, certs, social_url").eq("trainer_id", trainerId).maybeSingle(),
    db.from("trainer_applications").select("certification, cert_files, experience_years, specialties, about, social_url").eq("trainer_id", trainerId).maybeSingle(),
  ]);
  if (!prof.data) return null;
  const name = (prof.data.full_name as string) ?? "";
  const r = row.data as (Omit<CoachPage, "name">) | null;
  if (r) return { name, ...r, specialties: r.specialties ?? [], certs: (r.certs ?? []) as CoachCert[] };
  const a = app.data as { certification: string; cert_files: CertFile[] | null; experience_years: number; specialties: string | null; about: string | null; social_url: string | null } | null;
  if (!a) return { name, photo_path: null, headline: null, about: null, experience_years: null, specialties: [], certs: [], social_url: null };
  return { photo_path: null, ...pageFromApplication({ name, ...a }) };
}

/** remove private files (only paths inside the trainer's own folder) */
async function dropFiles(db: Db, bucket: string, trainerId: string, paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p && p.startsWith(`${trainerId}/`) && !p.includes(".."));
  if (list.length) await db.storage.from(bucket).remove(list);
}

/** copy the approved photo from the private bucket to the public one */
async function publishPhoto(db: Db, trainerId: string, kycPath: string): Promise<string | null> {
  const { data, error } = await db.storage.from(KYC).download(kycPath);
  if (error || !data) return null;
  const type = data.type && ["image/jpeg", "image/png", "image/webp"].includes(data.type) ? data.type : "image/jpeg";
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const path = `${trainerId}/${Date.now()}.${ext}`;
  const up = await db.storage.from(PHOTOS).upload(path, data, { contentType: type, cacheControl: "86400", upsert: false });
  return up.error ? null : path;
}

async function writePage(db: Db, trainerId: string, p: CoachPage) {
  const { error } = await db.from("coach_profiles").upsert({
    trainer_id: trainerId, photo_path: p.photo_path, headline: p.headline, about: p.about, experience_years: p.experience_years,
    specialties: p.specialties, certs: p.certs, social_url: p.social_url,
  });
  if (error) throw new Error(error.message);
  // the gym listing shows the same words (when the trainer has one)
  await db.from("onsite_profiles").update({ headline: p.headline, about: p.about, specialties: p.specialties }).eq("trainer_id", trainerId);
}

/**
 * The admin approved the trainer: their page goes up from the application (certificates with a file count as
 * checked), the payout account sent with it becomes the payout account, and the ID check done here also counts for
 * เทรนที่ยิม. The ID card and the selfie are deleted once checked (PDPA: keep only what is needed).
 */
export async function publishFromApplication(db: Db, adminId: string, trainerId: string) {
  const { data: a } = await db.from("trainer_applications")
    .select("certification, cert_files, experience_years, specialties, about, social_url, photo_path, id_card_path, id_selfie_path, legal_name")
    .eq("trainer_id", trainerId).maybeSingle();
  const { data: prof } = await db.from("profiles").select("full_name").eq("id", trainerId).maybeSingle();
  if (!a) return { page: false, bank: false, id: false };
  const page = pageFromApplication({ ...(a as unknown as Parameters<typeof pageFromApplication>[0]), name: (prof?.full_name as string) ?? "" });
  const { data: existing } = await db.from("coach_profiles").select("photo_path").eq("trainer_id", trainerId).maybeSingle();
  const photo = a.photo_path ? await publishPhoto(db, trainerId, a.photo_path as string) : null;
  await writePage(db, trainerId, { ...page, photo_path: photo ?? (existing?.photo_path as string | null) ?? null });
  let id = false;
  if (a.id_card_path && a.id_selfie_path) {
    const { data: op } = await db.from("onsite_profiles").select("id_status").eq("trainer_id", trainerId).maybeSingle();
    if (op?.id_status !== "verified") {
      await db.from("onsite_profiles").upsert({
        trainer_id: trainerId, id_status: "verified", id_legal_name: (a.legal_name as string | null) ?? (prof?.full_name as string) ?? null,
        id_files: [], id_note: null, id_checked_at: new Date().toISOString(), id_checked_by: adminId,
      });
    }
    id = true;
  }
  await dropFiles(db, KYC, trainerId, [a.id_card_path as string, a.id_selfie_path as string, a.photo_path as string]);
  await db.from("trainer_applications").update({ id_card_path: null, id_selfie_path: null, photo_path: null }).eq("trainer_id", trainerId);
  const { data: bankReq } = await db.from("coach_profile_requests").select("id").eq("trainer_id", trainerId).eq("kind", "bank").eq("status", "pending").maybeSingle();
  const bank = bankReq ? (await decideRequest(db, adminId, bankReq.id as string, "approved", null, { quiet: true })).ok : false;
  return { page: true, bank, id };
}

export type RequestKind = "profile" | "bank" | "price" | "online_price";
/** where the trainer sees each kind of request */
export const REQUEST_HOME: Record<RequestKind, string> = { profile: "/trainer/profile", bank: "/trainer/earnings", price: "/trainer/prices", online_price: "/trainer/prices" };
export const REQUEST_LABEL: Record<RequestKind, string> = { profile: "โปรไฟล์", bank: "บัญชีรับเงิน", price: "ราคาเทรนที่ยิม", online_price: "ราคาเทรนออนไลน์" };
type Req = {
  id: string; trainer_id: string; kind: RequestKind; changes: ProfileChanges & Partial<PriceAsk> & Partial<Pick<OnlinePriceAsk, "prices">>; bank_code: string | null; account_last4: string | null;
  holder_name: string | null; account_enc: string | null; bank_book_path: string | null; status: string;
};

/** files a request brought that the page won't use (a turned-down or replaced request) */
function requestFiles(r: Pick<Req, "changes" | "bank_book_path">) {
  return [r.bank_book_path, r.changes?.photo_path, ...(r.changes?.certs ?? []).map((c) => c.path), ...(r.changes?.files ?? []).map((f) => f.path)];
}

/** the trainer replaces or withdraws a waiting request: its new files go with it */
export async function closeRequest(db: Db, trainerId: string, kind: RequestKind, keep: string[] = []) {
  const { data } = await db.from("coach_profile_requests").select("id, changes, bank_book_path").eq("trainer_id", trainerId).eq("kind", kind).eq("status", "pending").maybeSingle();
  if (!data) return false;
  await db.from("coach_profile_requests").update({ status: "withdrawn", decided_at: new Date().toISOString(), account_enc: null, bank_book_path: null }).eq("id", data.id).eq("status", "pending");
  await dropFiles(db, KYC, trainerId, requestFiles(data as Req).filter((p) => !p || !keep.includes(p)));
  return true;
}

/**
 * The admin approves or turns down a change. Approving a bank account makes it the payout account (the full number
 * goes to the payout provider when one is connected); the sealed number and the bank book are cleared either way.
 * Approving a price makes it the trainer's special price for new sales, if it is still not below the standard price
 * of their rank today (README 6.30); its proof stays with the request (the admin may look again later).
 */
export async function decideRequest(db: Db, adminId: string, id: string, outcome: "approved" | "rejected", note: string | null, opts: { quiet?: boolean } = {}): Promise<{ ok: boolean; error?: string; trainerId?: string; kind?: RequestKind; price?: { rate: number; trial: number } | { packages: OnlinePriceAsk["prices"] } }> {
  const { data } = await db.from("coach_profile_requests").select("id, trainer_id, kind, changes, bank_code, account_last4, holder_name, account_enc, bank_book_path, status").eq("id", id).maybeSingle();
  const r = data as Req | null;
  if (!r || r.status !== "pending") return { ok: false, error: "รายการนี้ถูกจัดการไปแล้ว" };
  if (outcome === "rejected" && !note?.trim()) return { ok: false, error: "ใส่เหตุผลให้เทรนเนอร์รู้ว่าต้องแก้อะไร" };
  const now = new Date().toISOString();
  if (outcome === "approved" && r.kind === "bank") {
    const key = bankKey();
    const provider = payoutProvider();
    let recipientId: string | null = null;
    if (provider) {
      const number = key ? unseal(r.account_enc, key) : null;
      try {
        recipientId = await provider.registerRecipient({ trainerId: r.trainer_id, bankCode: r.bank_code!, accountNumber: number ?? "", holderName: r.holder_name! });
      } catch (e) {
        console.error("register recipient failed", e);
        return { ok: false, error: "ลงทะเบียนบัญชีกับผู้ให้บริการโอนเงินไม่สำเร็จ ลองใหม่" };
      }
    }
    const { error } = await db.from("trainer_bank_accounts").upsert({
      trainer_id: r.trainer_id, bank_code: r.bank_code, account_last4: r.account_last4, holder_name: r.holder_name,
      provider_recipient_id: recipientId, account_enc: r.account_enc, verified_at: now, verified_by: adminId,
    });
    if (error) return { ok: false, error: error.message };
  }
  if (outcome === "approved" && r.kind === "price") {
    const [cfg, standing] = await Promise.all([getPricing(), loadRank(db, r.trainer_id, "onsite")]);
    // a monthly price (เหมารายเดือน, README 6.34) comes with the request only when the trainer asked for one;
    // the price sheet (README 6.37) sends a price per pack (plans) and the list of what was asked (fields)
    const monthly = r.changes.monthly != null ? Number(r.changes.monthly) : null;
    const plans = Object.fromEntries(Object.entries(r.changes.plans ?? {}).map(([k, v]) => [k, Number(v)]));
    const fields = Array.isArray(r.changes.fields) ? r.changes.fields.map(String) : undefined;
    const ask = { rate: Number(r.changes.rate), trial: Number(r.changes.trial), monthly, plans, fields };
    if (!priceAskStillOk(cfg, standing.rank, ask)) return { ok: false, error: `บางแพ็กต่ำกว่าราคากลางระดับ ${RANKS[standing.rank].label} ตอนนี้ (หรือเกินเพดาน) อนุมัติไม่ได้ ส่งกลับให้เทรนเนอร์แก้` };
    const session = !fields || fields.includes("rate") || fields.includes("trial");
    const { error } = await db.from("onsite_profiles").upsert({
      trainer_id: r.trainer_id, admin_note: `คำขอเทรนเนอร์: ${String(r.changes.reason ?? "").trim()}`.slice(0, 300),
      ...(session ? { admin_rate: ask.rate, admin_trial: ask.trial } : {}),
      ...(monthly != null ? { admin_monthly: monthly } : {}),
    });
    if (error) return { ok: false, error: error.message };
    if (Object.keys(plans).length) {
      const { error: e2 } = await db.from("onsite_plan_prices").upsert(Object.entries(plans).map(([plan, price]) => ({ trainer_id: r.trainer_id, plan, price_satang: price, source: "admin", updated_at: now })));
      if (e2) return { ok: false, error: "บันทึกราคารายแพ็กไม่ได้ (รันไฟล์ SQL 20261206000000_plan_prices.sql ก่อน)" };
    }
  }
  if (outcome === "approved" && r.kind === "online_price") {
    const ids = (r.changes.prices ?? []).map((x) => x.package_id);
    const { data: pk } = await db.from("packages").select("*").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
    const ask = { prices: r.changes.prices ?? [] };
    if (!onlineAskStillOk((pk ?? []) as Package[], ask)) return { ok: false, error: "บางแพ็กเกจต่ำกว่าราคากลางตอนนี้ เกินเพดาน หรือปิดขายแล้ว อนุมัติไม่ได้ ส่งกลับให้เทรนเนอร์แก้" };
    const { error } = await db.from("coach_package_prices").upsert(ask.prices.map((x) => ({
      trainer_id: r.trainer_id, package_id: x.package_id, price_satang: x.price, approved_at: now, approved_by: adminId,
      note: `คำขอเทรนเนอร์: ${String(r.changes.reason ?? "").trim()}`.slice(0, 300),
    })));
    if (error) return { ok: false, error: error.message };
  }
  let dropAfter: string[] = [];
  if (outcome === "approved" && (r.kind === "price" || r.kind === "online_price")) {
    // the proof of an earlier approved price isn't needed once this one replaces it (keep only what is needed)
    const { data: older } = await db.from("coach_profile_requests").select("changes").eq("trainer_id", r.trainer_id).eq("kind", r.kind).eq("status", "approved");
    dropAfter = ((older ?? []) as { changes: Partial<PriceAsk> }[]).flatMap((o) => (o.changes?.files ?? []).map((f) => f.path));
  }
  if (outcome === "approved" && r.kind === "profile") {
    const before = await loadCoachPage(db, r.trainer_id);
    if (!before) return { ok: false, error: "ไม่พบเทรนเนอร์" };
    const photo = r.changes.photo_path ? await publishPhoto(db, r.trainer_id, r.changes.photo_path) : null;
    if (r.changes.photo_path && !photo) return { ok: false, error: "คัดลอกรูปโปรไฟล์ไม่สำเร็จ ลองใหม่" };
    const after = applyChanges(before, r.changes, photo);
    try {
      await writePage(db, r.trainer_id, after);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" };
    }
    if (r.changes.name) await db.from("profiles").update({ full_name: r.changes.name }).eq("id", r.trainer_id);
    // the old public photo and certificate files the page no longer uses
    if (photo && before.photo_path) await dropFiles(db, PHOTOS, r.trainer_id, [before.photo_path]);
    dropAfter = [r.changes.photo_path!, ...droppedCertFiles(before.certs, after.certs)];
  }
  const { data: done } = await db.from("coach_profile_requests")
    .update({ status: outcome, note: note?.trim() || null, decided_at: now, decided_by: adminId, account_enc: null, bank_book_path: null })
    .eq("id", r.id).eq("status", "pending").select("id");
  if (!done?.length) return { ok: false, error: "รายการนี้ถูกจัดการไปแล้ว" };
  // the bank book was only for the check; a turned-down request's new files aren't used
  await dropFiles(db, KYC, r.trainer_id, outcome === "rejected" ? requestFiles(r) : [r.bank_book_path, ...dropAfter]);
  if (!opts.quiet) {
    const what = REQUEST_LABEL[r.kind];
    const approvedBody = r.kind === "bank" ? "การถอนเงินครั้งต่อไปเข้าบัญชีใหม่"
      : r.kind === "price" && Array.isArray(r.changes.fields) ? `ราคาที่ยิมใหม่ ${r.changes.fields.length} แพ็ก ลูกค้าที่เลือกคุณเห็นราคาใหม่แล้ว ใช้กับการขายหลังจากนี้ แพ็กที่ขายไปแล้วราคาเดิม`
      : r.kind === "price" ? `ราคาใหม่ ${formatTHB(Number(r.changes.rate))}/ครั้ง${r.changes.monthly != null ? ` เหมาเดือน ${formatTHB(Number(r.changes.monthly))}/เดือน` : ""} ใช้กับแพ็กที่ขายหลังจากนี้ แพ็กที่ขายไปแล้วราคาเดิม`
      : r.kind === "online_price" ? "ลูกค้าที่เลือกคุณเห็นราคาใหม่แล้ว จ่ายราคาใหม่ตั้งแต่การซื้อหรือต่ออายุครั้งถัดไป ที่จ่ายไปแล้วราคาเดิม"
      : "หน้าโปรไฟล์ของคุณเปลี่ยนแล้ว";
    notify({
      userId: r.trainer_id, kind: `profile_${outcome}`, link: REQUEST_HOME[r.kind], key: `profile-req:${r.id}:${outcome}`,
      title: outcome === "approved" ? `แอดมินอนุมัติการแก้${what}แล้ว` : `แอดมินยังไม่อนุมัติการแก้${what}`,
      body: outcome === "approved" ? approvedBody : `เหตุผล: ${note?.trim()}`,
    });
  }
  return {
    ok: true, trainerId: r.trainer_id, kind: r.kind,
    price: r.kind === "price" ? { rate: Number(r.changes.rate), trial: Number(r.changes.trial) } : r.kind === "online_price" ? { packages: r.changes.prices ?? [] } : undefined,
  };
}

/**
 * A trainer sent a price request: every admin gets a notice (in the app and by email, once per request), on top of
 * the badge on คำขอจากเทรนเนอร์ and the banner on the overview.
 */
export async function tellAdmins(db: Db, n: { title: string; body: string; key: string; link?: string }) {
  const { data } = await db.from("profiles").select("id").eq("role", "admin").is("suspended_at", null).limit(20);
  notify(...((data ?? []) as { id: string }[]).map((a) => ({ userId: a.id, kind: "admin_price_request", link: n.link ?? "/admin/profile-requests", title: n.title, body: n.body, key: `${n.key}:${a.id}` })));
}

// ---------------------------------------------------------------- the public coach page
export interface CoachCard {
  /** coverUrl: the trainer's own cover (README 6.43, no approval) */
  id: string; name: string; photoUrl: string | null; coverUrl: string | null; headline: string | null; about: string | null; years: number | null; specialties: string[];
  certs: { name: string; verified: boolean }[]; url: string | null; rank: Rank; inviteCode: string | null; idVerified: boolean; bookable: boolean;
  reviews: ReviewStats | null;
}

/** what clients see on /coach/{id}: nothing for a trainer who is waiting, turned down, suspended or erased */
export async function coachCard(trainerId: string): Promise<CoachCard | null> {
  if (!/^[0-9a-f-]{36}$/i.test(trainerId)) return null;
  const db = createAdminClient();
  const { data: p } = await db.from("profiles").select("id, role, full_name, invite_code, approved_at, suspended_at, erased_at").eq("id", trainerId).maybeSingle();
  if (!p || p.role !== "trainer" || !p.approved_at || p.suspended_at || p.erased_at) return null;
  const [page, onsite, standing, stats, cover] = await Promise.all([
    loadCoachPage(db, trainerId),
    db.from("onsite_profiles").select("id_status, listed").eq("trainer_id", trainerId).maybeSingle(),
    loadRank(db, trainerId).catch(() => ({ rank: "bronze" as Rank })),
    reviewStatsFor([trainerId]).catch(() => new Map<string, ReviewStats>()),
    db.from("coach_profiles").select("cover_path").eq("trainer_id", trainerId).maybeSingle().then((r) => (r.data?.cover_path as string | null) ?? null),
  ]);
  if (!page) return null;
  const s = stats.get(trainerId);
  return {
    id: trainerId, name: page.name, photoUrl: photoUrl(db, page.photo_path), coverUrl: photoUrl(db, cover), headline: page.headline, about: page.about, years: page.experience_years,
    specialties: page.specialties.length ? page.specialties : [], certs: publicCerts(page.certs), url: page.social_url, rank: standing.rank,
    inviteCode: (p.invite_code as string | null) ?? null, idVerified: onsite.data?.id_status === "verified",
    bookable: onsite.data?.id_status === "verified" && !!onsite.data?.listed, reviews: s && s.count ? s : null,
  };
}

export const rankLabel = (r: Rank) => RANKS[r].label;
export { one, splitList };
