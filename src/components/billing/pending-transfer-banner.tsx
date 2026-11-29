import { Landmark } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatTHB } from "@/lib/format";
import { activeProviderId } from "@/lib/payments";
import { PendingTransferLink } from "./pending-transfer-link";

const WEEK = 7 * 86_400_000;

/**
 * Bank-transfer mode: an order made in the last 7 days that still waits for the buyer's slip, so a buyer who left
 * the pay page can find it again. Orders whose slip is with the admin don't show (their page says "กำลังตรวจยอด").
 */
export async function PendingTransferBanner({ userId }: { userId: string }) {
  if (activeProviderId() !== "transfer") return null;
  const db = createAdminClient();
  const since = new Date(Date.now() - WEEK).toISOString();
  const [pay, gym, pack, ad] = await Promise.all([
    db.from("payments").select("id, amount_satang").eq("client_id", userId).eq("provider", "transfer").eq("status", "pending").gte("created_at", since).order("created_at", { ascending: false }).limit(5),
    db.from("gym_orders").select("id, price_satang").eq("buyer_id", userId).eq("provider", "transfer").eq("status", "pending").gte("created_at", since).order("created_at", { ascending: false }).limit(5),
    db.from("session_packs").select("id, total_satang").eq("client_id", userId).eq("provider", "transfer").eq("status", "pending").gte("created_at", since).order("created_at", { ascending: false }).limit(5),
    db.from("ads").select("id, amount_satang").eq("created_by", userId).eq("provider", "transfer").eq("status", "approved").order("created_at", { ascending: false }).limit(5),
  ]);
  const open = [
    ...(pay.data ?? []).map((r) => ({ id: r.id as string, amount: r.amount_satang as number, href: `/client/billing/pay/${r.id}` })),
    ...(gym.data ?? []).map((r) => ({ id: r.id as string, amount: r.price_satang as number, href: `/pay/gym/${r.id}` })),
    ...(pack.data ?? []).map((r) => ({ id: r.id as string, amount: r.total_satang as number, href: `/pay/pack/${r.id}` })),
    ...(ad.data ?? []).map((r) => ({ id: r.id as string, amount: r.amount_satang as number, href: `/pay/ad/${r.id}` })),
  ];
  if (!open.length) return null;
  const { data: sent } = await db.from("transfer_reports").select("ref_id").eq("payer_id", userId).eq("status", "waiting").in("ref_id", open.map((o) => o.id));
  const waiting = new Set((sent ?? []).map((r) => r.ref_id as string));
  const todo = open.filter((o) => !waiting.has(o.id));
  if (!todo.length) return null;
  const first = todo[0];
  return (
    <PendingTransferLink href={first.href}>
      <Landmark size={20} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">รอโอนเงิน {formatTHB(first.amount, { decimals: true })}</span>
        {todo.length > 1 && <span> และอีก {todo.length - 1} รายการ</span>}
        <span className="block text-xs opacity-80">โอนหรือสแกน QR แล้วแนบสลิปเพื่อเปิดใช้งาน</span>
      </span>
      <span className="shrink-0 text-sm font-semibold">ชำระต่อ ›</span>
    </PendingTransferLink>
  );
}
