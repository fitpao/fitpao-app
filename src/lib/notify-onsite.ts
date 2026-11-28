import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendOnce } from "@/lib/notify";
import { siteUrl } from "@/lib/env";
import { addDays, todayISO } from "@/lib/dates";
import { bangkok } from "@/lib/onsite";
import { sendPush } from "@/lib/push";
import { sendLine } from "@/lib/line";
import { prefsOrDefault, soonText, soonWindow, type NotifyPrefs } from "@/lib/remind";
import { prepReminder } from "@/lib/session-prep";

/**
 * Booking notices for เทรนที่ยิม: a row in notifications (shown in the app) and an email (once per key, via
 * email_log; skipped quietly while Resend isn't set up). Sent after the response so the page answers quickly.
 */
export interface Notice { userId: string; kind: string; title: string; body?: string; link: string; key: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function noticeEmail(n: Pick<Notice, "title" | "body" | "link">, site: string) {
  const url = `${site.replace(/\/$/, "")}${n.link}`;
  return {
    subject: `ฟิตเป้า: ${n.title}`,
    text: `${n.title}\n\n${n.body ?? ""}\n\nเปิดในแอป: ${url}\n\nฟิตเป้า`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#17172b;max-width:520px">
<p style="font-size:18px;font-weight:700;margin:0 0 8px">${esc(n.title)}</p>${n.body ? `<p style="margin:0 0 16px">${esc(n.body)}</p>` : ""}
<p><a href="${esc(url)}" style="display:inline-block;background:#7047eb;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:600">เปิดในแอป</a></p>
<p style="color:#625d78;font-size:13px">ฟิตเป้า · อีเมลนี้ส่งอัตโนมัติเรื่องนัดเทรนของคุณ</p></div>`,
  };
}

async function deliver(list: Notice[]) {
  if (!list.length) return;
  const db = createAdminClient();
  const { error } = await db.from("notifications").insert(list.map((n) => ({ user_id: n.userId, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link })));
  if (error) console.error("[notify] notifications insert failed", error.message);
  // on the phone and in LINE too, for people who keep those on (README 6.45; skipped quietly until set up)
  const { data: prefRows } = await db.from("notify_prefs").select("user_id, push, line").in("user_id", [...new Set(list.map((n) => n.userId))]);
  const prefs = new Map((prefRows ?? []).map((r) => [r.user_id as string, prefsOrDefault(r as Partial<NotifyPrefs>)]));
  for (const n of list) {
    const p = prefs.get(n.userId) ?? prefsOrDefault(null);
    try {
      if (p.push) await sendPush(n.userId, { title: n.title, body: n.body, link: n.link, tag: n.key });
      if (p.line) await sendLine(n.userId, n, siteUrl());
    } catch (e) {
      console.error("[notify] phone/LINE failed", e);
    }
  }
  for (const n of list) {
    try {
      const { data } = await db.auth.admin.getUserById(n.userId);
      const to = data?.user?.email;
      if (!to || to.endsWith("@invalid.local")) continue;
      await sendOnce(db, n.key, n.userId, { to, ...noticeEmail(n, siteUrl()) });
    } catch (e) {
      console.error("[notify] email failed", e);
    }
  }
}

/** queue notices to go out after the response (or now, outside a request) */
export function notify(...list: Notice[]) {
  const run = () => deliver(list).catch((e) => console.error("[notify]", e));
  try {
    after(run);
  } catch {
    void run();
  }
}

export const whenText = (iso: string) =>
  new Intl.DateTimeFormat("th-TH", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

/** the people and place of a session, for writing notices */
export async function sessionParties(sessionId: string) {
  const { data } = await createAdminClient()
    .from("onsite_sessions")
    .select("id, starts_at, client_id, trainer_id, client:profiles!onsite_sessions_client_id_fkey(full_name), trainer:profiles!onsite_sessions_trainer_id_fkey(full_name), gym:gyms(name), pack:session_packs(mode, place_label)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data) return null;
  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
  const pack = one(data.pack as unknown as { mode: string; place_label: string | null } | null);
  // what the trainer asked the client to get ready (README 6.59); read on its own so reminders still go before that SQL is run
  const { data: prep } = await createAdminClient().from("onsite_sessions").select("prep_extra").eq("id", sessionId).maybeSingle();
  return {
    prepLine: prepReminder((prep?.prep_extra as string[] | null) ?? []),
    id: data.id as string, starts_at: data.starts_at as string, client_id: data.client_id as string, trainer_id: data.trainer_id as string,
    client: one(data.client as unknown as { full_name: string } | null)?.full_name || "ลูกค้า",
    trainer: one(data.trainer as unknown as { full_name: string } | null)?.full_name || "เทรนเนอร์",
    place: pack?.mode === "mobile" ? `นอกยิม (${pack.place_label ?? "สถานที่ของลูกค้า"})` : one(data.gym as unknown as { name: string } | null)?.name ?? "ยิม",
  };
}

/**
 * Daily (the 08:00 cron): remind both sides of tomorrow's booked sessions, once each (reminded_at).
 */
export async function sendSessionReminders(now = Date.now()) {
  const db = createAdminClient();
  const tomorrow = addDays(todayISO(), 1);
  const from = new Date(Date.parse(`${tomorrow}T00:00:00+07:00`)).toISOString();
  const to = new Date(Date.parse(`${tomorrow}T00:00:00+07:00`) + 86_400_000).toISOString();
  const { data } = await db.from("onsite_sessions").select("id").eq("status", "booked").is("reminded_at", null).gte("starts_at", from).lt("starts_at", to).limit(500);
  let sent = 0;
  for (const row of data ?? []) {
    const { data: claimed } = await db.from("onsite_sessions").update({ reminded_at: new Date(now).toISOString() }).eq("id", row.id).is("reminded_at", null).select("id");
    if (!claimed?.length) continue;
    const s = await sessionParties(row.id as string);
    if (!s) continue;
    const t = `${whenText(s.starts_at)} ที่ ${s.place}`;
    const want = await wantsOf(db, [s.client_id, s.trainer_id]);
    await deliver([
      { userId: s.client_id, kind: "reminder", title: "พรุ่งนี้มีนัดเทรน", body: `${t} กับ ${s.trainer} · ${s.prepLine} · เลื่อนหรือยกเลิกฟรีได้ถึง 12 ชั่วโมงก่อนนัด`, link: "/client/onsite", key: `onsite-remind:${s.id}:c` },
      { userId: s.trainer_id, kind: "reminder", title: "พรุ่งนี้มีนัดเทรน", body: `${t} กับ ${s.client}`, link: "/trainer/onsite", key: `onsite-remind:${s.id}:t` },
    ].filter((n) => want(n.userId).day_before));
    sent++;
  }
  return { sessions: sent, day: tomorrow, at: bangkok(now).date };
}

/** each person's reminder settings (no row: everything on) */
async function wantsOf(db: ReturnType<typeof createAdminClient>, ids: string[]) {
  const { data } = await db.from("notify_prefs").select("user_id, day_before, two_hours, push, line").in("user_id", ids);
  const m = new Map((data ?? []).map((r) => [r.user_id as string, prefsOrDefault(r as Partial<NotifyPrefs>)]));
  return (id: string) => m.get(id) ?? prefsOrDefault(null);
}

/**
 * Every 15 minutes (/api/cron/reminders): 2 hours before each booked session, to the client and the trainer, once
 * (reminded_soon_at), for those who keep it on (README 6.45).
 */
export async function sendSoonReminders(now = Date.now()) {
  const db = createAdminClient();
  const w = soonWindow(now);
  const { data, error } = await db.from("onsite_sessions").select("id").eq("status", "booked").is("checked_in_at", null).is("reminded_soon_at", null).gt("starts_at", w.from).lte("starts_at", w.to).limit(500);
  if (error) return { sessions: 0, error: error.message };
  let sent = 0;
  for (const row of data ?? []) {
    const { data: claimed } = await db.from("onsite_sessions").update({ reminded_soon_at: new Date(now).toISOString() }).eq("id", row.id).is("reminded_soon_at", null).select("id");
    if (!claimed?.length) continue;
    const s = await sessionParties(row.id as string);
    if (!s) continue;
    const when = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(s.starts_at));
    const want = await wantsOf(db, [s.client_id, s.trainer_id]);
    const c = soonText(false, s.trainer, `วันนี้ ${when}`, s.place, s.prepLine);
    const t = soonText(true, s.client, `วันนี้ ${when}`, s.place);
    await deliver([
      { userId: s.client_id, kind: "reminder", title: c.title, body: c.body, link: "/client/onsite", key: `onsite-soon:${s.id}:c` },
      { userId: s.trainer_id, kind: "reminder", title: t.title, body: t.body, link: "/trainer/onsite", key: `onsite-soon:${s.id}:t` },
    ].filter((n) => want(n.userId).two_hours));
    sent++;
  }
  return { sessions: sent };
}

/** the same 2-hour reminder for Wellness bookings (README 6.46), to the client and the provider's account */
export async function sendWellnessReminders(now = Date.now()) {
  const db = createAdminClient();
  const w = soonWindow(now);
  const { data, error } = await db.from("wellness_bookings").select("id, client_id, provider_id, service_id, starts_at").eq("status", "booked").is("reminded_soon_at", null).gt("starts_at", w.from).lte("starts_at", w.to).limit(500);
  if (error) return { bookings: 0, error: error.message };
  let sent = 0;
  for (const b of data ?? []) {
    const { data: claimed } = await db.from("wellness_bookings").update({ reminded_soon_at: new Date(now).toISOString() }).eq("id", b.id).is("reminded_soon_at", null).select("id");
    if (!claimed?.length) continue;
    const [{ data: p }, { data: s }, { data: c }] = await Promise.all([
      db.from("wellness_providers").select("name, address, owner_id").eq("id", b.provider_id).maybeSingle(),
      db.from("wellness_services").select("name").eq("id", b.service_id).maybeSingle(),
      db.from("profiles").select("full_name").eq("id", b.client_id).maybeSingle(),
    ]);
    const when = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(b.starts_at as string));
    const owner = (p?.owner_id as string | null) ?? null;
    const want = await wantsOf(db, [b.client_id as string, ...(owner ? [owner] : [])]);
    await deliver([
      { userId: b.client_id as string, kind: "reminder", title: `วันนี้ ${when} ${s?.name ?? "นัด Wellness"}`, body: `${p?.name ?? ""}${p?.address ? ` · ${p.address}` : ""} · จ่ายที่ร้าน`, link: "/client/wellness", key: `w-soon:${b.id}:c` },
      ...(owner ? [{ userId: owner, kind: "reminder", title: `วันนี้ ${when} ${c?.full_name ?? "ลูกค้า"}`, body: s?.name ?? "", link: "/provider", key: `w-soon:${b.id}:p` }] : []),
    ].filter((n) => want(n.userId).two_hours));
    sent++;
  }
  return { bookings: sent };
}
