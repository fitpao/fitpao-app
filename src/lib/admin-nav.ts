import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { NavItem } from "@/components/shell/nav";

/**
 * Every back-office page with what is waiting on it (badge), shared by the sidebar and the overview's menu
 * (on a phone the tab bar has room for five; the overview lists the rest).
 */
export async function adminNav(db: ReturnType<typeof createAdminClient>): Promise<(NavItem & { group: string })[]> {
  const n = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
  const [payouts, pending, requests, breaches, idChecks, disputes, flagged, adReview, cases, newExercises, profileReqs, packReqs, dataEdits, lateBills, aiDrafts, gymBankReqs, adPics, slips] = await Promise.all([
    n(db.from("payouts").select("id", { count: "exact", head: true }).eq("status", "processing")),
    n(db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "trainer").is("approved_at", null).is("suspended_at", null)),
    n(db.from("data_requests").select("id", { count: "exact", head: true }).eq("status", "open")),
    n(db.from("data_breaches").select("id", { count: "exact", head: true }).is("closed_at", null)),
    n(db.from("onsite_profiles").select("trainer_id", { count: "exact", head: true }).eq("id_status", "pending")),
    n(db.from("onsite_sessions").select("id", { count: "exact", head: true }).not("disputed_at", "is", null).is("resolved_at", null)),
    n(db.from("gym_visits").select("id", { count: "exact", head: true }).eq("status", "flagged")),
    n(db.from("ads").select("id", { count: "exact", head: true }).eq("status", "review")),
    n(db.from("trainer_cases").select("id", { count: "exact", head: true }).eq("status", "open")),
    n(db.from("exercise_library").select("id", { count: "exact", head: true }).eq("status", "new")),
    n(db.from("coach_profile_requests").select("id, trainer:profiles!coach_profile_requests_trainer_id_fkey!inner(approved_at)", { count: "exact", head: true }).eq("status", "pending").not("trainer.approved_at", "is", null)),
    // clients asking for more time or a refund on a pack at the gym (README 6.35; 0 before that SQL is run)
    n(db.from("pack_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
    // data fixes waiting for a second admin (README 6.43; 0 before that SQL is run)
    n(db.from("admin_data_edits").select("id", { count: "exact", head: true }).eq("status", "pending")),
    // Wellness fee invoices past their due date (README 6.47; 0 before that SQL is run)
    n(db.from("wellness_invoices").select("id", { count: "exact", head: true }).eq("status", "issued").lt("due_on", new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10))),
    n(db.from("ai_images").select("id", { count: "exact", head: true }).eq("status", "draft")),
    // gyms' new payout accounts (README 6.53; 0 before that SQL is run)
    n(db.from("gym_bank_requests").select("id", { count: "exact", head: true }).eq("status", "pending")),
    // owners' ad graphics waiting (README 6.55)
    n(db.from("ads").select("id", { count: "exact", head: true }).not("image_pending", "is", null)),
    // transfer slips to check (README 6.63; 0 before that SQL is run)
    n(db.from("transfer_slips").select("id", { count: "exact", head: true }).eq("status", "submitted")),
  ]);
  // 6.64: one block per group, in this order (the side menu shows each group's name once); the phone tab bar takes the
  // first five not marked mobile: false — ภาพรวม, รับโอนเงิน, ถอนเงิน, ผู้ใช้, เทรนเนอร์/ยิม — the rest are on ภาพรวม
  return [
    { group: "ภาพรวม", href: "/admin", label: "ภาพรวม", icon: "dashboard" },
    // money in and out: slips are checked every day (README 6.63)
    { group: "เงินเข้า-ออก", href: "/admin/transfers", label: "รับโอนเงิน", icon: "billing", badge: slips },
    { group: "เงินเข้า-ออก", href: "/admin/payouts", label: "ถอนเงิน", icon: "payouts", badge: payouts },
    { group: "เงินเข้า-ออก", href: "/admin/revenue", label: "รายได้", icon: "reports", mobile: false },
    { group: "เงินเข้า-ออก", href: "/admin/payments", label: "การชำระเงิน", icon: "billing", mobile: false },
    { group: "เงินเข้า-ออก", href: "/admin/packages", label: "แพ็กเกจ", icon: "packages", mobile: false },
    { group: "เงินเข้า-ออก", href: "/admin/pricing", label: "ราคาและค่าธรรมเนียม", icon: "pricing", mobile: false },
    { group: "ผู้ใช้และเทรนเนอร์", href: "/admin/users", label: "ผู้ใช้", icon: "clients", badge: pending },
    { group: "ผู้ใช้และเทรนเนอร์", href: "/admin/trainers", label: "เทรนเนอร์/ยิม", icon: "rank", badge: idChecks + disputes },
    { group: "ผู้ใช้และเทรนเนอร์", href: "/admin/profile-requests", label: "คำขอเทรนเนอร์/ยิม", icon: "profile", mobile: false, badge: profileReqs + gymBankReqs },
    { group: "ผู้ใช้และเทรนเนอร์", href: "/admin/cases", label: "แฟ้มคดี", icon: "cases", mobile: false, badge: cases },
    { group: "ยิมและเทรนที่ยิม", href: "/admin/gyms", label: "ยิม", icon: "gyms", mobile: false },
    { group: "ยิมและเทรนที่ยิม", href: "/admin/onsite", label: "เทรนเนอร์ที่ยิม", icon: "workouts", mobile: false, badge: idChecks + disputes + packReqs },
    { group: "ยิมและเทรนที่ยิม", href: "/admin/reviews", label: "รีวิวเทรนเนอร์", icon: "star", mobile: false },
    { group: "ยิมและเทรนที่ยิม", href: "/admin/wellness", label: "Wellness", icon: "health", mobile: false, badge: lateBills },
    { group: "การตลาด", href: "/admin/promo", label: "ดีลและโฆษณา", icon: "promo", mobile: false, badge: adReview + adPics },
    { group: "การตลาด", href: "/admin/quests", label: "ภารกิจและเช็คอิน", icon: "quests", mobile: false, badge: flagged },
    // AI images waiting for a decision (README 6.48; 0 before that SQL is run)
    { group: "การตลาด", href: "/admin/ai-images", label: "สร้างภาพ AI", icon: "image", mobile: false, badge: aiDrafts },
    { group: "ตั้งค่าและระบบ", href: "/admin/settings", label: "สวิตช์ฟีเจอร์", icon: "switches", mobile: false },
    { group: "ตั้งค่าและระบบ", href: "/admin/exercises", label: "คลังท่าฝึก", icon: "workouts", mobile: false, badge: newExercises },
    { group: "ตั้งค่าและระบบ", href: "/admin/data", label: "แก้ข้อมูล", icon: "tools", mobile: false, badge: dataEdits },
    { group: "ตั้งค่าและระบบ", href: "/admin/pdpa", label: "PDPA", icon: "pdpa", mobile: false, badge: requests + breaches },
    { group: "ตั้งค่าและระบบ", href: "/admin/audit", label: "บันทึกการใช้งาน", icon: "audit", mobile: false },
  ];
}
