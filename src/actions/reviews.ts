"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { audit, done, requireAdmin } from "@/lib/admin";
import { safePath } from "@/lib/safe-path";
import { checkReply, checkReview } from "@/lib/reviews";
import { myReview } from "@/lib/review-data";
import { notify } from "@/lib/notify-onsite";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function back(path: string, message: string, isError = false): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${isError ? "error" : "ok"}=${encodeURIComponent(message)}`);
}
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** a client writes or edits their review of a trainer they really trained with */
export async function saveReview(formData: FormData) {
  const me = await requireRole("client");
  const trainerId = str(formData, "trainer_id");
  const here = (safePath(str(formData, "back"), "/client") ?? "/client/onsite").split("?")[0].split("#")[0];
  const rating = Number(str(formData, "rating"));
  const body = str(formData, "body");
  if (!UUID.test(trainerId)) back(here, "ไม่พบเทรนเนอร์", true);
  const bad = checkReview({ rating, body });
  if (bad) back(here, bad, true);
  const { can, mine } = await myReview(me.id, trainerId);
  if (!can) back(here, "รีวิวได้หลังเทรนกับเทรนเนอร์คนนี้จริงแล้ว (เทรนที่ยิมเสร็จ 1 ครั้ง หรือโค้ชออนไลน์ครบ 7 วัน)", true);
  const db = createAdminClient();
  if (mine) {
    const { error } = await db.from("trainer_reviews").update({ rating, body: body || null }).eq("id", mine.id).eq("client_id", me.id);
    if (error) back(here, "บันทึกรีวิวไม่สำเร็จ", true);
  } else {
    const { error } = await db.from("trainer_reviews").insert({ trainer_id: trainerId, client_id: me.id, rating, body: body || null });
    if (error) back(here, "บันทึกรีวิวไม่สำเร็จ", true);
    notify({ userId: trainerId, kind: "review", title: `มีรีวิวใหม่ ${"★".repeat(rating)}`, body: body ? body.slice(0, 140) : "ลูกค้าให้คะแนนคุณ", link: "/trainer/onsite/reviews", key: `review:${trainerId}:${me.id}` });
  }
  revalidatePath("/client", "layout");
  revalidatePath("/trainer/onsite/reviews");
  back(here, mine ? (mine.hidden_at ? "แก้รีวิวแล้ว (รีวิวนี้ถูกซ่อนอยู่ ทีมงานจะดูอีกครั้ง)" : "แก้รีวิวแล้ว") : "ขอบคุณสำหรับรีวิว");
}

/** the trainer answers a review, once */
export async function replyReview(formData: FormData) {
  const me = await requireRole("trainer");
  const here = "/trainer/onsite/reviews";
  const id = str(formData, "review_id");
  const reply = str(formData, "reply");
  if (!UUID.test(id)) back(here, "ไม่พบรีวิว", true);
  const bad = checkReply(reply);
  if (bad) back(here, bad, true);
  const db = createAdminClient();
  const { data, error } = await db.from("trainer_reviews").update({ reply, replied_at: new Date().toISOString() }).eq("id", id).eq("trainer_id", me.id).is("replied_at", null).select("client_id").maybeSingle();
  if (error || !data) back(here, "ตอบรีวิวนี้ไปแล้ว (ตอบได้ครั้งเดียว)", true);
  notify({ userId: data.client_id as string, kind: "review", title: "เทรนเนอร์ตอบรีวิวของคุณ", body: reply.slice(0, 140), link: "/client/onsite#reviews", key: `review-reply:${id}` });
  revalidatePath(here);
  back(here, "ตอบรีวิวแล้ว");
}

// ================================================================ admin
/** hide a review that breaks the rules (personal data, abuse, not about the training) — never because it's negative */
export async function adminHideReview(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/reviews";
  const id = str(formData, "review_id");
  const reason = str(formData, "reason").slice(0, 200);
  if (!UUID.test(id)) done(BACK, "ไม่พบรีวิว", true);
  if (reason.length < 2) done(BACK, "ใส่เหตุผลที่ซ่อน (ผู้เขียนเห็นเหตุผลนี้)", true);
  const { data } = await db.from("trainer_reviews").update({ hidden_at: new Date().toISOString(), hidden_by: admin.id, hide_reason: reason }).eq("id", id).is("hidden_at", null).select("client_id, trainer_id").maybeSingle();
  if (!data) done(BACK, "รีวิวนี้ถูกซ่อนไปแล้ว", true);
  await audit(db, admin.id, "review_hide", "review", id, { reason, trainer: data.trainer_id });
  notify({ userId: data.client_id as string, kind: "review", title: "รีวิวของคุณถูกซ่อน", body: reason, link: "/client/onsite#reviews", key: `review-hide:${id}:${Date.now()}` });
  revalidatePath("/", "layout");
  done(BACK, "ซ่อนรีวิวแล้ว");
}
export async function adminShowReview(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const BACK = "/admin/reviews";
  const id = str(formData, "review_id");
  if (!UUID.test(id)) done(BACK, "ไม่พบรีวิว", true);
  const { data } = await db.from("trainer_reviews").update({ hidden_at: null, hidden_by: null, hide_reason: null }).eq("id", id).not("hidden_at", "is", null).select("id").maybeSingle();
  if (!data) done(BACK, "รีวิวนี้แสดงอยู่แล้ว", true);
  await audit(db, admin.id, "review_show", "review", id);
  revalidatePath("/", "layout");
  done(BACK, "แสดงรีวิวอีกครั้งแล้ว");
}
