import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO } from "@/lib/dates";
import { loadRank } from "@/lib/rank";
import { trainerIncome } from "@/lib/wallet-data";
import { CHANNEL_LABEL, monthOf } from "@/lib/wallet";
import { bookLines, yearMonths, type PayoutLite } from "@/lib/account-book";
import { toCsv } from "@/lib/money-report";

const baht = (satang: number) => (satang / 100).toFixed(2);

/** the trainer's own account book for one year, line by line, as CSV (their own rows only, read as them) */
export async function GET(request: Request) {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const now = todayISO().slice(0, 7);
  const y = Number(new URL(request.url).searchParams.get("y"));
  const year = y >= 2020 && y <= Number(now.slice(0, 4)) ? y : Number(now.slice(0, 4));
  const { feePct, holdDays } = await loadRank(supabase, trainer.id);
  const [income, { data: outs }] = await Promise.all([
    trainerIncome(trainer.id, { feePct, holdDays }, 2000),
    supabase.from("payouts").select("id, amount_satang, status, requested_at, paid_at").eq("trainer_id", trainer.id).limit(2000),
  ]);
  const payouts = (outs ?? []) as PayoutLite[];
  const rows: (string | number)[][] = [];
  for (const m of yearMonths(year, now)) {
    for (const l of bookLines(income, payouts, m).lines) {
      rows.push([l.at.slice(0, 10), monthOf(l.at), l.kind === "in" ? "รายรับ" : l.kind === "cost" ? "ค่าใช้จ่าย" : "ถอนเงิน", l.channel ? CHANNEL_LABEL[l.channel] : "", l.title, l.detail, baht(l.gross), baht(l.fee), baht(l.amount), l.kind === "out" && l.status !== "paid" ? "รอโอน" : baht(l.balance)]);
    }
  }
  const csv = toCsv(["วันที่", "เดือน", "ประเภท", "ช่องทาง", "ลูกค้า/รายการ", "รายละเอียด", "ลูกค้าจ่าย", "ค่าธรรมเนียม", "เข้า/ออก", "คงเหลือ"], rows);
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="fitpao-account-book-${year}.csv"`, "cache-control": "no-store" } });
}
