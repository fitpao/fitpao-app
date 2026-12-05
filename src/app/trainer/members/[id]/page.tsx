import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, RefreshCw, ReceiptText } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { packState } from "@/lib/own-packs";
import { cancelOwnPack, undoOwnPackUse, useOwnPack } from "@/actions/own-packs";
import { AdminNotice } from "@/components/admin/notice";
import { SignaturePad } from "@/components/sign/signature-pad";
import { SignatureView } from "@/components/sign/signature-view";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "สมาชิก" };

/** one package: what's left, use a session with the member's signature, the history, renew, receipt */
export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: k }, { data: uses }] = await Promise.all([
    supabase.from("own_packs").select("*").eq("id", id).eq("trainer_id", me.id).maybeSingle(),
    supabase.from("own_pack_uses").select("id, used_at, note, signer_name, strokes, undone_at").eq("pack_id", id).order("used_at", { ascending: false }).limit(200),
  ]);
  if (!k) notFound();
  const today = todayISO();
  const st = packState(k, today);
  const canUse = st.live;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/trainer/members" className="inline-flex items-center gap-1 self-start text-sm text-muted hover:text-ink"><ChevronLeft size={16} aria-hidden /> สมาชิกของฉัน</Link>
      <PageHeader title={k.member_name} description={`${k.title}${k.member_phone ? ` · ${k.member_phone}` : ""}`} action={<Link href={`/trainer/members/new?renew=${k.id}`} className={buttonClass("secondary", "sm")}><RefreshCw size={16} aria-hidden /> ต่ออายุ</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <section className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-[12px] bg-nav p-3 text-on-accent"><p className="text-xs opacity-80">{st.left != null ? "เหลือ" : "แบบ"}</p><p className="num font-display text-3xl font-semibold">{st.left != null ? st.left : "เหมา"}</p><p className="num text-xs opacity-80">{st.left != null ? `จาก ${k.sessions} ครั้ง` : `ใช้แล้ว ${k.used} ครั้ง`}</p></div>
        <div className="rounded-[12px] border border-line bg-surface p-3"><p className="text-xs text-muted">หมดอายุ</p><p className="text-[15px] font-semibold">{k.expires_on ? formatThaiDate(k.expires_on, "short") : "ไม่มี"}</p><p className="num text-xs text-muted">{st.daysLeft != null ? (st.daysLeft >= 0 ? `อีก ${st.daysLeft} วัน` : "หมดแล้ว") : ""}</p></div>
        <div className="rounded-[12px] border border-line bg-surface p-3"><p className="text-xs text-muted">สถานะ</p><p className="pt-1">{st.renewSoon ? <Badge tone="yellow">ใกล้หมด</Badge> : st.live ? <Badge tone="green">{st.label}</Badge> : <Badge tone="neutral">{st.label}</Badge>}</p><p className="num pt-1 text-xs text-muted">{formatTHB(Number(k.price_satang))}</p></div>
      </section>
      {(st.renewSoon || !st.live) && k.status !== "canceled" && <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-sm">{st.live ? "แพ็กใกล้หมด ชวนต่ออายุตอนเทรนครั้งนี้ได้เลย" : "แพ็กนี้ใช้ต่อไม่ได้แล้ว"} <Link href={`/trainer/members/new?renew=${k.id}`} className="font-semibold text-brand-ink underline-offset-4 hover:underline">ต่ออายุ</Link></p>}

      {canUse && (
        <form action={useOwnPack} className="flex flex-col gap-3 rounded-[14px] border-2 border-brand/40 bg-surface p-4">
          <input type="hidden" name="pack_id" value={k.id} />
          <h2 className="text-[17px] font-semibold">ตัด 1 ครั้ง · ให้สมาชิกเซ็นรับการเทรน</h2>
          <label className="flex flex-col gap-1.5 text-sm font-medium">ชื่อผู้ลงชื่อ<Input name="signer_name" defaultValue={k.member_name} maxLength={120} autoComplete="off" /></label>
          <SignaturePad label="สมาชิกเซ็นในกรอบ" required />
          <label className="flex flex-col gap-1.5 text-sm font-medium">บันทึกสั้นๆ (ถ้ามี)<Input name="note" maxLength={200} placeholder="เช่น ขา + core" /></label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="no_sign" className="size-4 accent-[var(--brand)]" /> ไม่ให้เซ็นครั้งนี้</label>
            <SubmitButton size="lg">ยืนยันตัดครั้ง</SubmitButton>
          </div>
        </form>
      )}

      <Panel>
        <PanelHeader title={`ประวัติการเทรน (${(uses ?? []).filter((u) => !u.undone_at).length})`} action={k.receipt_id ? <Link href={`/receipts/trainer/${k.receipt_id}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink"><ReceiptText size={14} aria-hidden /> ใบเสร็จ</Link> : Number(k.price_satang) > 0 ? <Link href={`/trainer/receipts/new?${new URLSearchParams({ buyer: k.member_name, desc: k.title, price: String(Number(k.price_satang) / 100), pack: k.id, ...(k.client_id ? { client: k.client_id } : {}) })}`} className="text-sm font-medium text-brand-ink">ออกใบเสร็จ</Link> : undefined} />
        {!uses?.length ? <p className="px-4 py-4 text-sm text-muted">ยังไม่ได้ตัดครั้ง</p> : (
          <ul className="divide-y divide-line">
            {uses.map((u, i) => (
              <li key={u.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${u.undone_at ? "opacity-50" : ""}`}>
                <span className="num w-8 text-sm text-muted">#{uses.length - i}</span>
                <div className="min-w-0 flex-1">
                  <p className="num text-sm font-medium">{formatDateTime(u.used_at)}{u.undone_at ? " · ยกเลิกแล้ว" : ""}</p>
                  {u.note && <p className="text-xs text-muted">{u.note}</p>}
                </div>
                {u.strokes ? <SignatureView sig={{ strokes: u.strokes, signer_name: u.signer_name, signed_at: u.used_at, device: "trainer" }} /> : <span className="text-xs text-muted">ไม่ได้เซ็น</span>}
                {!u.undone_at && u.used_at.slice(0, 10) >= today.slice(0, 10) && i === 0 && (
                  <form action={undoOwnPackUse}><input type="hidden" name="pack_id" value={k.id} /><input type="hidden" name="use_id" value={u.id} /><ConfirmButton message="ยกเลิกการตัดครั้งนี้? (ทำได้เฉพาะวันนี้)" className={buttonClass("ghost", "sm", "text-muted")}>ยกเลิก</ConfirmButton></form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {k.status === "active" && (
        <form action={cancelOwnPack} className="self-start"><input type="hidden" name="pack_id" value={k.id} /><ConfirmButton message="ยกเลิกแพ็กนี้? ประวัติยังอยู่" className={buttonClass("ghost", "sm", "text-muted")}>ยกเลิกแพ็ก</ConfirmButton></form>
      )}
    </div>
  );
}
