"use server";

// A trainer's own cover and words, live at once (README 6.43); the name, face photo and certificates still go to the
// admin (actions/coach.ts). Checked here, written with the server key (trainers have no write on coach_profiles),
// every change logged in self_edits.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadCoachPage } from "@/lib/coach-data";
import { changed, coachBasicsIssue, splitList } from "@/lib/self-edit";
import { logSelfEdits, publishStaged } from "@/lib/self-edit-data";

const back = (path: string, msg: string, isError = false): never => redirect(`${path}?${isError ? "error" : "ok"}=${encodeURIComponent(msg)}`);
const safeBack = (p: unknown) => (p === "/trainer/onsite/setup" ? p : "/trainer/profile");

export async function saveCoachBasics(formData: FormData) {
  const me = await requireRole("trainer");
  const path = safeBack(formData.get("back"));
  const b = {
    headline: String(formData.get("headline") ?? "").trim(),
    about: String(formData.get("about") ?? "").trim(),
    years: Number(String(formData.get("years") ?? "").trim() || "0"),
    specialties: splitList(String(formData.get("specialties") ?? "")),
  };
  const issue = coachBasicsIssue(b);
  if (issue) back(path, issue, true);
  const db = createAdminClient();
  const [page, row] = await Promise.all([loadCoachPage(db, me.id), db.from("coach_profiles").select("cover_path").eq("trainer_id", me.id).maybeSingle()]);
  if (!page) back(path, "บัญชียังไม่พร้อม", true);
  const staged = String(formData.get("cover") ?? "");
  let cover = (row.data?.cover_path as string | null) ?? null;
  if (formData.get("cover_remove") === "1") cover = null;
  if (staged) {
    const p = await publishStaged(db, me.id, staged, "coach-photos", me.id, "cover");
    if (!p) back(path, "อัปโหลดรูป cover ไม่สำเร็จ ใช้รูป JPG หรือ PNG ไม่เกิน 2 MB", true);
    cover = p;
  }
  const before = { cover_path: row.data?.cover_path ?? null, headline: page!.headline ?? "", about: page!.about ?? "", experience_years: page!.experience_years ?? 0, specialties: page!.specialties };
  const after = { cover_path: cover, headline: b.headline, about: b.about, experience_years: b.years, specialties: b.specialties };
  const fields = changed(before, after) as string[];
  if (!fields.length) back(path, "ยังไม่ได้แก้อะไร", true);
  // the page row may not exist yet (approved before 6.27): start it from the page as shown
  const { error } = await db.from("coach_profiles").upsert({
    trainer_id: me.id, photo_path: page!.photo_path, certs: page!.certs, social_url: page!.social_url,
    headline: b.headline || null, about: b.about || null, experience_years: b.years, specialties: b.specialties, cover_path: cover,
  });
  if (error) back(path, error.message, true);
  await db.from("onsite_profiles").update({ headline: b.headline || null, about: b.about || null, specialties: b.specialties }).eq("trainer_id", me.id);
  await logSelfEdits(db, me.id, { type: "coach", id: me.id }, before, after, fields);
  revalidatePath(`/coach/${me.id}`);
  revalidatePath("/trainer", "layout");
  back(path, "บันทึกแล้ว ลูกค้าเห็นทันที");
}
