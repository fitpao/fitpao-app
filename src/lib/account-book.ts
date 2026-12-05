/**
 * สมุดบัญชีรายรับของเทรนเนอร์ (README 6.67; pure, tested in account-book.test.ts). The wallet's rows read like an
 * account book: per month what clients paid, the platform fee, costs (day passes at partner gyms), the net that came in
 * and what was withdrawn, and per row a running balance. Money in satang, months in Bangkok time. Nothing here changes
 * how money is counted: it only adds up the IncomeRow values the wallet already shows.
 */
import { monthOf, type IncomeChannel, type IncomeRow } from "@/lib/wallet";

export interface PayoutLite { id: string; amount_satang: number; status: string; requested_at: string; paid_at: string | null }
export interface BookMonth {
  month: string;
  /** sales (rows with money in) */ count: number;
  /** what the clients paid, incl. travel */ gross: number;
  fee: number;
  /** day passes and other money out of the trainer's pay */ costs: number;
  /** gross − fee − costs */ net: number;
  /** transferred to the bank (paid payouts, by the day they were paid) */ withdrawn: number;
  byChannel: Record<IncomeChannel, number>;
}
export interface BookLine { id: string; at: string; kind: "in" | "cost" | "out"; title: string; detail: string; gross: number; fee: number; amount: number; balance: number; channel?: IncomeChannel; status?: string }

const empty = (month: string): BookMonth => ({ month, count: 0, gross: 0, fee: 0, costs: 0, net: 0, withdrawn: 0, byChannel: { online: 0, gym: 0, mobile: 0 } });

/** one row per month asked for (oldest first), plus the total of those months */
export function bookMonths(income: IncomeRow[], payouts: PayoutLite[], months: string[]) {
  const map = new Map(months.map((m) => [m, empty(m)]));
  for (const r of income) {
    const b = map.get(monthOf(r.at));
    if (!b) continue;
    if (r.paid > 0) { b.count++; b.gross += r.paid; b.fee += r.paid - r.net; }
    else b.costs += -r.net;
    b.net += r.net;
    b.byChannel[r.channel] += r.net;
  }
  for (const p of payouts) {
    if (p.status !== "paid" || !p.paid_at) continue;
    const b = map.get(monthOf(p.paid_at));
    if (b) b.withdrawn += p.amount_satang;
  }
  const rows = months.map((m) => map.get(m)!);
  const total = rows.reduce((t, b) => ({
    ...t, count: t.count + b.count, gross: t.gross + b.gross, fee: t.fee + b.fee, costs: t.costs + b.costs, net: t.net + b.net, withdrawn: t.withdrawn + b.withdrawn,
    byChannel: { online: t.byChannel.online + b.byChannel.online, gym: t.byChannel.gym + b.byChannel.gym, mobile: t.byChannel.mobile + b.byChannel.mobile },
  }), empty("total"));
  return { rows, total };
}

/**
 * One month's lines, oldest first, with a running balance that starts from everything net before the month (money in
 * less paid withdrawals). Withdrawals being transferred show but don't move the balance until paid; failed ones are left out.
 */
export function bookLines(income: IncomeRow[], payouts: PayoutLite[], month: string): { opening: number; lines: BookLine[]; closing: number } {
  let opening = 0;
  for (const r of income) if (monthOf(r.at) < month) opening += r.net;
  for (const p of payouts) if (p.status === "paid" && p.paid_at && monthOf(p.paid_at) < month) opening -= p.amount_satang;
  const raw: Omit<BookLine, "balance">[] = [
    ...income.filter((r) => monthOf(r.at) === month).map((r) => r.paid > 0
      ? { id: r.id, at: r.at, kind: "in" as const, title: r.client, detail: r.what, gross: r.paid, fee: r.paid - r.net, amount: r.net, channel: r.channel }
      : { id: r.id, at: r.at, kind: "cost" as const, title: r.client, detail: r.what, gross: 0, fee: 0, amount: r.net, channel: r.channel }),
    ...payouts.filter((p) => p.status !== "failed" && monthOf(p.paid_at ?? p.requested_at) === month).map((p) => ({
      id: `o:${p.id}`, at: p.paid_at ?? p.requested_at, kind: "out" as const, title: "ถอนเข้าบัญชีธนาคาร", detail: p.status === "paid" ? "โอนแล้ว" : "กำลังโอน",
      gross: 0, fee: 0, amount: -p.amount_satang, status: p.status,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  let bal = opening;
  const lines = raw.map((l) => {
    if (l.kind !== "out" || l.status === "paid") bal += l.amount;
    return { ...l, balance: bal };
  });
  return { opening, lines, closing: bal };
}

/** the months (YYYY-MM) of one calendar year up to the given month */
export function yearMonths(year: number, upTo: string) {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).filter((m) => m <= upTo);
}
