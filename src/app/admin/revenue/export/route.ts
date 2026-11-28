import { audit, requireAdmin } from "@/lib/admin";
import { monthKeys, monthLabel } from "@/lib/admin-stats";
import { todayISO } from "@/lib/dates";
import { monthMoney, toCsv } from "@/lib/money-report";
import { loadMoneyRows, namesOf } from "@/lib/money-data";

const baht = (satang: number) => (satang / 100).toFixed(2);

/** the month's report as CSV for the accountant (audited: it lists what each trainer and gym earned) */
export async function GET(request: Request) {
  const { admin, db } = await requireAdmin();
  const url = new URL(request.url);
  const months = monthKeys(todayISO(), 24);
  const month = months.includes(url.searchParams.get("m") ?? "") ? url.searchParams.get("m")! : months.at(-1)!;
  const kind = ["trainers", "gyms"].includes(url.searchParams.get("kind") ?? "") ? url.searchParams.get("kind")! : "summary";
  const m = monthMoney(await loadMoneyRows(), month);
  const names = await namesOf(m.trainers.map((t) => t.trainerId), m.gyms.map((g) => g.gymId));
  let csv: string;
  if (kind === "trainers") {
    csv = toCsv(["เทรนเนอร์", "รหัส", "ออนไลน์ (รายการ)", "ออนไลน์ ยอดขาย", "ออนไลน์ ค่าธรรมเนียม", "ที่ยิม (แพ็ก)", "ที่ยิม (ครั้ง)", "ที่ยิม ยอดขาย", "ที่ยิม ค่าธรรมเนียม", "ค่าเดินทาง", "เทรนเนอร์ได้"],
      m.trainers.map((t) => [names.trainer.get(t.trainerId) ?? "", t.trainerId, t.online.n, baht(t.online.gross), baht(t.online.fee), t.onsite.n, t.onsite.sessions, baht(t.onsite.gross), baht(t.onsite.fee), baht(t.onsite.travel), baht(t.net)]));
  } else if (kind === "gyms") {
    csv = toCsv(["ยิม", "รหัส", "บัตรรายวัน", "สมาชิก", "บัตรเทรนเนอร์", "PT ของยิม", "ค่าเข้ากับเทรนเนอร์", "ยอดขายรวม", "ค่าธรรมเนียม", "ยิมได้"],
      m.gyms.map((g) => [names.gym.get(g.gymId) ?? "", g.gymId, baht(g.day.gross), baht(g.member.gross), baht(g.trainer.gross), baht(g.pt.gross), baht(g.venue.gross), baht(g.gross), baht(g.fee), baht(g.net)]));
  } else {
    const p = m.platform;
    csv = toCsv(["รายการ", "บาท"], [
      ["เดือน", monthLabel(month)], ["ลูกค้าจ่าย", baht(m.clientsPaid)], ["เรียกเก็บพาร์ทเนอร์ (โค้ดในแอป)", baht(m.codes)],
      ["ค่าธรรมเนียมโค้ชออนไลน์", baht(p.online)], ["แพ็กออนไลน์ที่ไม่มีโค้ช", baht(p.house)], ["ค่าธรรมเนียมเทรนที่ยิม", baht(p.onsite)], ["ค่าธรรมเนียมยิม", baht(p.gym)], ["โฆษณา", baht(p.ads)],
      ["ส่วนลดเทศกาลที่ฟิตเป้าออก", baht(-p.subsidy)], ["ฟิตเป้าได้", baht(p.total)], ["เทรนเนอร์ได้", baht(m.toTrainers)], ["ยิมได้", baht(m.toGyms)],
    ]);
  }
  await audit(db, admin.id, "export_revenue", "setting", null, { month, kind });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="fitpao-${kind}-${month}.csv"`, "Cache-Control": "no-store" } });
}
