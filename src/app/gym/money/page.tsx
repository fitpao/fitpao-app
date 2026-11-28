import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { bankKey } from "@/lib/payouts";
import { BANK_CODES } from "@/lib/validators";
import { gymRequestPayout, gymSaveBank } from "@/actions/gym";
import { BANK_LABEL } from "@/lib/banks";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { DocField } from "@/components/coach/doc-field";

export const metadata = { title: "เงินของยิม" };

export default async function GymMoneyPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  // owner only: money and the bank account
  const { me, gym } = await requireGymStaff({ owner: true });
  const sp = await searchParams;
  const db = createAdminClient();
  const [bal, bank, outs, cfg] = await Promise.all([
    db.rpc("gym_balance", { p_gym: gym.id }).maybeSingle(),
    db.from("gym_bank_accounts").select("bank_code, account_last4, holder_name, updated_at").eq("gym_id", gym.id).maybeSingle(),
    db.from("payouts").select("id, amount_satang, status, bank_code, account_last4, requested_at, paid_at, provider_ref, failure_reason").eq("gym_id", gym.id).order("requested_at", { ascending: false }).limit(20),
    getPricing(),
  ]);
  // a new account waits for the admin (README 6.53): the one waiting, or the last answer if it was turned down
  const { data: reqs } = await db.from("gym_bank_requests").select("bank_code, account_last4, holder_name, status, note, created_at, decided_at").eq("gym_id", gym.id).neq("status", "withdrawn").order("created_at", { ascending: false }).limit(1);
  const req = (reqs?.[0] ?? null) as { bank_code: string; account_last4: string; holder_name: string; status: string; note: string | null; created_at: string; decided_at: string | null } | null;
  const b = (bal.data ?? { available: 0, pending: 0, processing: 0, paid_out: 0 }) as { available: number; pending: number; processing: number; paid_out: number };
  const acct = bank.data as { bank_code: string; account_last4: string; holder_name: string; updated_at: string } | null;
  const canSave = !!bankKey();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เงินของยิม" description={`ยอดจากการขายในแอป หลังหักค่าธรรมเนียม ${cfg.gym.feePct}% ถอนได้หลังลูกค้าจ่าย ${cfg.gym.holdDays} วัน แอดมินโอนให้ภายในวันทำการถัดไป`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["ถอนได้", b.available, "text-green"], ["รอเคลียร์", b.pending, ""], ["กำลังโอน", b.processing, ""], ["โอนแล้วทั้งหมด", b.paid_out, ""]] as const).map(([t, v, c]) => (
          <Panel key={t} className="p-4"><p className="text-sm text-muted">{t}</p><p className={`num text-xl font-semibold ${c}`}>{formatTHB(Number(v))}</p></Panel>
        ))}
      </div>

      <Panel>
        <PanelHeader title="ขอถอนเงิน" />
        <form action={gymRequestPayout} className="flex flex-wrap items-end gap-3 p-4">
          <Label hint="ขั้นต่ำ 300 บาท">จำนวน (บาท)<Input name="amount" inputMode="decimal" required defaultValue={Number(b.available) >= 30000 ? Number(b.available) / 100 : ""} className="num w-40" /></Label>
          <SubmitButton size="sm" disabled={!acct || Number(b.available) < 30000}>ขอถอน</SubmitButton>
          {!acct && <p className="w-full text-sm text-muted">เพิ่มบัญชีรับเงินด้านล่างก่อน</p>}
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="บัญชีรับเงินของยิม" action={acct ? <span className="text-xs text-muted">แก้ล่าสุด {formatDateTime(acct.updated_at)}</span> : null} />
        {acct && <p className="border-b border-line px-4 py-3 text-[15px]">{BANK_LABEL[acct.bank_code] ?? acct.bank_code} ···{acct.account_last4} · {acct.holder_name}</p>}
        {req?.status === "pending" && (
          <p role="status" className="flex flex-wrap items-center gap-2 border-b border-line bg-yellow-soft px-4 py-3 text-[15px]">
            <Badge tone="blue">รอแอดมินตรวจ</Badge> {BANK_LABEL[req.bank_code] ?? req.bank_code} ···{req.account_last4} · {req.holder_name}
            <span className="w-full text-sm text-muted">ส่งเมื่อ {formatDateTime(req.created_at)} · ระหว่างนี้การถอนยังเข้าบัญชีเดิม{acct ? "" : " (ยังถอนไม่ได้จนกว่าจะอนุมัติ)"}</span>
          </p>
        )}
        {req?.status === "rejected" && (
          <p role="status" className="border-b border-line bg-red-soft px-4 py-3 text-[15px] text-red">
            บัญชี ···{req.account_last4} ไม่ผ่านการตรวจ{req.note ? `: ${req.note}` : ""} · ส่งใหม่ได้ด้านล่าง
          </p>
        )}
        {!canSave ? (
          <p className="p-4 text-sm text-muted">ยังเพิ่มบัญชีไม่ได้ ผู้ดูแลระบบต้องตั้งค่าการเก็บเลขบัญชีก่อน</p>
        ) : (
          <form action={gymSaveBank} className="flex flex-col gap-3 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label>ธนาคาร<Select name="bank_code" defaultValue={acct?.bank_code ?? "kbank"}>{BANK_CODES.map((c) => <option key={c} value={c}>{BANK_LABEL[c]}</option>)}</Select></Label>
              <Label>เลขบัญชี<Input name="account_number" inputMode="numeric" autoComplete="off" required placeholder="10–12 หลัก" className="num" /></Label>
              <Label>ชื่อบัญชี<Input name="holder_name" defaultValue={acct?.holder_name ?? ""} required maxLength={80} /></Label>
            </div>
            <DocField userId={me.id} name="bank_book_path" label="รูปหน้าสมุดบัญชี" allow="image" hint="หน้าที่เห็นชื่อบัญชีและเลขบัญชี แอดมินใช้เทียบก่อนอนุมัติ" />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" required className="mt-0.5 size-4" /> ยืนยันว่าเป็นบัญชีของยิมหรือของเจ้าของยิม แอดมินฟิตเป้าแก้บัญชีนี้ไม่ได้</label>
            <div><SubmitButton size="sm" variant="secondary">ส่งให้แอดมินตรวจ</SubmitButton></div>
            <p className="text-xs text-muted">แอปแสดงแค่ 4 ตัวท้าย เลขเต็มถูกเข้ารหัสไว้ให้แอดมินใช้ตอนโอนเท่านั้น</p>
          </form>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ประวัติการถอน" />
        {(outs.data ?? []).length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่เคยถอน</p>
        ) : (
          <ul className="divide-y divide-line">
            {(outs.data ?? []).map((p) => (
              <li key={p.id as string} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[15px]">
                <span className="w-32 text-sm text-muted">{formatDateTime(p.requested_at as string)}</span>
                <span className="num min-w-0 flex-1 font-medium">{formatTHB(p.amount_satang as number)}</span>
                <Badge tone={p.status === "paid" ? "green" : p.status === "failed" ? "red" : "yellow"}>{p.status === "paid" ? "โอนแล้ว" : p.status === "failed" ? "ตีกลับ" : "กำลังโอน"}</Badge>
                {(p.provider_ref || p.failure_reason) && <span className="w-full text-sm text-muted">{p.status === "failed" ? p.failure_reason : `อ้างอิง ${p.provider_ref}`}</span>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
