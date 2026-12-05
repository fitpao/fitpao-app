"use server";

import { revalidatePath } from "next/cache";
import { audit, backTo, done, requireAdmin } from "@/lib/admin";
import { GUIDES_MISSING, isSwitchKey, PHASE2_MISSING, SWITCH_INFO, SWITCH_KEYS, SWITCHES_MISSING } from "@/lib/features";


/**
 * Turn one feature switch on or off for everyone.
 * Admins only: requireAdmin() checks role = 'admin' in profiles on the server, and browsers cannot write the
 * table at all (RLS: read only), so the secret-key write below is the only way in. Every change is audited.
 */
export async function adminSetSwitch(formData: FormData) {
  const { admin, db } = await requireAdmin();
  // the switch can sit on another admin page too (หลังบ้าน → Wellness)
  const BACK = backTo(formData.get("back"), "/admin/settings");
  const key = String(formData.get("key") ?? "");
  const value = String(formData.get("enabled") ?? "");
  if (!isSwitchKey(key) || (value !== "on" && value !== "off")) done(BACK, "ข้อมูลไม่ถูกต้อง", true);
  const enabled = value === "on";
  const info = SWITCH_INFO[key];
  const label = info.label;
  // features still being moved in from the demo can't be turned on yet
  if (enabled && info.locked) done(BACK, `${label}: ${info.locked}`, true);

  // สมาชิกเทรนเนอร์ V2 opens only once the admin approved the plan prices and the fee policy (README 6.71)
  if (enabled && key === "trainer_v2") {
    const [plans, pol] = await Promise.all([
      db.from("trainer_saas_plan_versions").select("plan_key").eq("status", "approved"),
      db.from("fee_policy_versions").select("id").eq("status", "approved").limit(1),
    ]);
    const have = new Set((plans.data ?? []).map((r) => r.plan_key as string));
    if (plans.error || pol.error) done(BACK, "ยังไม่ได้รันไฟล์ SQL ของสมาชิกเทรนเนอร์ V2 (20261220000000 ถึง 20261222000000)", true);
    const lack = [...(["free", "coach", "pro"] as const).filter((k) => !have.has(k)).map((k) => `ราคาแพ็ก ${k.toUpperCase()}`), ...(pol.data?.length ? [] : ["อัตราค่าคอม"])];
    if (lack.length) done("/admin/trainer-v2", `อนุมัติ${lack.join(", ")} ที่หน้านี้ก่อน แล้วจึงเปิดสวิตช์`, true);
  }
  const { data: current, error: readError } = await db.from("feature_switches").select("enabled").eq("key", key).maybeSingle();
  if (readError) done(BACK, SWITCHES_MISSING, true);
  if (current && current.enabled === enabled) done(BACK, `${label}${enabled ? "เปิด" : "ปิด"}อยู่แล้ว`);
  if (enabled && info.needs?.length) {
    const { data: rows } = await db.from("feature_switches").select("key, enabled").in("key", info.needs);
    const off = info.needs.filter((n) => !(rows ?? []).some((r) => r.key === n && r.enabled));
    if (off.length) done(BACK, `เปิด${off.map((n) => SWITCH_INFO[n].label).join(" และ ")}ก่อน แล้วจึงเปิด${label}`, true);
  }
  // turning a prerequisite off: the features that need it stop with it (they read as off); say so
  const dependants = enabled ? [] : SWITCH_KEYS.filter((k) => SWITCH_INFO[k].needs?.includes(key));

  const { error } = await db.from("feature_switches").upsert({ key, enabled, updated_at: new Date().toISOString(), updated_by: admin.id });
  // the tour keys only exist after 20261115000000_guides.sql, the phase 2–3 keys after 20261116000000_phase2_foundation.sql
  if (error) {
    const phase2 = ["onsite", "find", "gyms", "quests", "ads"].includes(key);
    const wellness = key.startsWith("wellness_") ? "ยังไม่ได้รัน SQL 20261210000000_wellness.sql" : key === "home_groups" ? "ยังไม่ได้รัน SQL 20261217000000_home_groups.sql" : null;
    done(BACK, error.message.includes("feature_switches_key_check") ? (wellness ?? (phase2 ? PHASE2_MISSING : GUIDES_MISSING)) : error.message, true);
  }
  await audit(db, admin.id, enabled ? "feature_on" : "feature_off", "setting", key, { feature: label });
  // every page reads the switches on its next request
  revalidatePath("/", "layout");
  const also = dependants.length ? ` (${dependants.map((k) => SWITCH_INFO[k].label).join(" ")} หยุดไปด้วยจนกว่าจะเปิดกลับ)` : "";
  done(BACK, `${enabled ? "เปิด" : "ปิด"}${label}แล้ว มีผลกับทุกคนตั้งแต่หน้าถัดไปที่เปิด${also}`);
}
