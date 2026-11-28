// Pure helpers for the admin overview (unit tested)
import { toLocalISODate } from "@/lib/dates";

/** trainer_id null = no coach earned a share (no coach, or the coach was suspended): the platform keeps it all */
export interface PaidRow { amount_satang: number; fee_pct: number | null; paid_at: string | null; status: string; trainer_id?: string | null }

/** The last n months as "YYYY-MM", oldest first, ending with the month of `today` */
export function monthKeys(today: string, n = 6): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

/** Gross takings, platform fee and coach share per month (Thai time); only payments that succeeded count */
export function revenueByMonth(rows: PaidRow[], months: string[]) {
  const out = months.map((month) => ({ month, gross: 0, fee: 0, coach: 0, count: 0 }));
  for (const r of rows) {
    if (r.status !== "succeeded" || !r.paid_at) continue;
    const row = out.find((o) => o.month === toLocalISODate(r.paid_at!).slice(0, 7));
    if (!row) continue;
    const fee = r.trainer_id === null ? r.amount_satang : Math.round((r.amount_satang * Number(r.fee_pct ?? 20)) / 100);
    row.gross += r.amount_satang;
    row.fee += fee;
    row.coach += r.amount_satang - fee;
    row.count++;
  }
  return out;
}

const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
export const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return `${TH_MONTH[m - 1]} ${String((y + 543) % 100).padStart(2, "0")}`;
};

/** ฿12.5k style for axis labels */
export const compactBaht = (satang: number) => {
  const b = satang / 100;
  if (b >= 1_000_000) return `฿${(b / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (b >= 1_000) return `฿${(b / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return `฿${Math.round(b)}`;
};
