"use server";

import { revalidatePath } from "next/cache";
import { audit, done, requireAdmin } from "@/lib/admin";
import { checkExerciseName, exKey, tidyName } from "@/lib/exercises";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACK = "/admin/exercises";
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/**
 * Tidy the shared exercise library: confirm a trainer's name, rename it, merge a duplicate into the name to keep
 * (typing the old one then gives the kept one), hide it, or bring it back. Saved workouts keep their names.
 */
export async function adminExercise(formData: FormData) {
  const { admin, db } = await requireAdmin();
  const id = str(formData, "id");
  const action = str(formData, "action");
  if (!UUID.test(id)) done(BACK, "ไม่พบท่านี้", true);
  const { data: e } = await db.from("exercise_library").select("id, name, key, status").eq("id", id).maybeSingle();
  if (!e || e.status === "builtin") done(BACK, "แก้ได้เฉพาะท่าที่เทรนเนอร์เพิ่ม", true);
  const now = new Date().toISOString();
  let detail: Record<string, unknown> = { exercise: e!.name };

  if (action === "ok" || action === "reopen") {
    await db.from("exercise_library").update({ status: "ok", merged_into: null, updated_at: now }).eq("id", id);
  } else if (action === "hide") {
    await db.from("exercise_library").update({ status: "hidden", merged_into: null, updated_at: now }).eq("id", id);
  } else if (action === "rename") {
    const name = tidyName(str(formData, "name"));
    const bad = checkExerciseName(name);
    if (bad) done(BACK, bad, true);
    const { data: clash } = await db.from("exercise_library").select("id, name").eq("key", exKey(name)).neq("id", id).maybeSingle();
    if (clash) done(BACK, `มีท่า “${clash.name}” อยู่แล้ว ใช้ “รวมกับท่าที่ซ้ำ” แทน`, true);
    const { error } = await db.from("exercise_library").update({ name, key: exKey(name), status: "ok", updated_at: now }).eq("id", id);
    if (error) done(BACK, "แก้ชื่อไม่สำเร็จ", true);
    detail = { ...detail, to: name };
  } else if (action === "merge") {
    const into = str(formData, "into");
    const { data: target } = await db.from("exercise_library").select("id, name, status").eq("key", exKey(into)).maybeSingle();
    if (!target || target.id === id || target.status === "hidden") done(BACK, "เลือกท่าที่จะรวมเข้าไป", true);
    await db.from("exercise_library").update({ status: "hidden", merged_into: target!.id, updated_at: now }).eq("id", id);
    // names already merged into this one now lead to the kept one too
    await db.from("exercise_library").update({ merged_into: target!.id, updated_at: now }).eq("merged_into", id);
    detail = { ...detail, to: target!.name };
  } else {
    done(BACK, "ไม่รู้จักคำสั่งนี้", true);
  }
  await audit(db, admin.id, `exercise_${action}`, "setting", id, detail);
  revalidatePath(BACK);
  done(BACK, { ok: "ตรวจแล้ว", reopen: "เปิดให้เลือกได้อีกครั้ง", hide: "ซ่อนแล้ว ไม่ขึ้นให้เลือก", rename: "แก้ชื่อแล้ว", merge: "รวมแล้ว พิมพ์ชื่อเดิมจะได้ท่าที่เก็บไว้" }[action] ?? "บันทึกแล้ว");
}
