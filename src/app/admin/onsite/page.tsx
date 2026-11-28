import Link from "next/link";
import { audit, requireAdmin } from "@/lib/admin";
import { formatDateTime, formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { packLabel, refundAmount, STATUS_LABEL, type SessionStatus } from "@/lib/onsite";
import { EXTEND_REASONS, GRANT_MAX_DAYS, REQUEST_STATUS } from "@/lib/pack-requests";
import { adminDecidePackRequest } from "@/actions/pack-requests";
import { DocLink } from "@/components/admin/doc-link";
import { adminExtendPack, adminRefundSessions, adminResolveDispute, adminReviewId, adminSetOnsitePrice } from "@/actions/admin-onsite";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เทรนเนอร์ที่ยิม" };

type Person = { id: string; full_name: string } | { id: string; full_name: string }[] | null;
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function AdminOnsitePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; id?: string }> }) {
  const { admin, db } = await requireAdmin();
  const sp = await searchParams;
  const [pendingRes, disputesRes, profilesRes, packsRes, packReqRes] = await Promise.all([
    db.from("onsite_profiles").select("trainer_id, id_legal_name, id_files, updated_at, trainer:profiles!onsite_profiles_trainer_id_fkey(id, full_name)").eq("id_status", "pending").order("updated_at"),
    db.from("onsite_sessions").select("id, starts_at, status, reported_at, dispute_note, disputed_at, client:profiles!onsite_sessions_client_id_fkey(id, full_name), trainer:profiles!onsite_sessions_trainer_id_fkey(id, full_name), gym:gyms(name)").not("disputed_at", "is", null).is("resolved_at", null).order("disputed_at"),
    db.from("onsite_profiles").select("trainer_id, id_status, admin_rate, admin_trial, admin_note, listed, trainer:profiles!onsite_profiles_trainer_id_fkey(id, full_name)").order("updated_at", { ascending: false }).limit(100),
    db.from("session_packs").select("id, kind, sessions, refunded_sessions, total_satang, price_satang, venue_fee_satang, paid_at, expires_on, client:profiles!session_packs_client_id_fkey(id, full_name), trainer:profiles!session_packs_trainer_id_fkey(id, full_name), gym:gyms(name)").eq("status", "paid").order("paid_at", { ascending: false }).limit(30),
    // clients' requests: more time (illness) or a refund (changed mind) — README 6.35
    db.from("pack_requests").select("id, kind, reason, days, note, files, created_at, client_id, pack:session_packs(id, kind, sessions, refunded_sessions, price_satang, venue_fee_satang, travel_fee_satang, total_satang, paid_at, expires_on, mode, place_label, client:profiles!session_packs_client_id_fkey(id, full_name), trainer:profiles!session_packs_trainer_id_fkey(id, full_name), gym:gyms(name))").eq("status", "pending").order("created_at"),
  ]);
  type PackReq = {
    id: string; kind: "extend" | "refund"; reason: keyof typeof EXTEND_REASONS | "changed_mind"; days: number | null; note: string | null; files: { name: string; path: string }[]; created_at: string; client_id: string;
    pack: { id: string; kind: string; sessions: number; refunded_sessions: number; price_satang: number; venue_fee_satang: number; travel_fee_satang: number | null; total_satang: number; paid_at: string; expires_on: string | null; mode: string; place_label: string | null; client: Person; trainer: Person; gym: { name: string } | { name: string }[] | null } | null;
  };
  const packReqs = (packReqRes.error ? [] : packReqRes.data ?? []) as unknown as PackReq[];
  const pending = (pendingRes.data ?? []) as { trainer_id: string; id_legal_name: string | null; id_files: string[]; updated_at: string; trainer: Person }[];
  // ID photos: opened one trainer at a time with short-lived links; every look is audited (PDPA)
  const look = pending.find((p) => p.trainer_id === sp.id);
  let urls: string[] = [];
  if (look?.id_files.length) {
    const { data } = await db.storage.from("kyc-docs").createSignedUrls(look.id_files, 120);
    urls = (data ?? []).map((x) => x.signedUrl).filter(Boolean) as string[];
    await audit(db, admin.id, "view_id_docs", "user", look.trainer_id, { files: look.id_files.length });
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เทรนเนอร์ที่ยิม" description="คำร้องของลูกค้า (ขยายเวลา คืนเงิน) ยืนยันตัวตน ข้อโต้แย้งเรื่องไม่มา ราคาพิเศษรายคน และแพ็กที่ขายแล้ว (คืนครั้งที่ไม่ได้ใช้ ขยายวัน)" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {!packReqRes.error && (
        <Panel id="requests">
          <PanelHeader title={`คำร้องจากลูกค้า (${packReqs.length})`} />
          {packReqs.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีคำร้องค้าง ลูกค้าขอขยายเวลา (ป่วย/บาดเจ็บ) หรือขอคืนเงินเพราะเปลี่ยนใจได้จากหน้าแพ็กของตัวเอง</p> : (
            <ul className="divide-y divide-line">
              {packReqs.map((r) => {
                const k = r.pack;
                if (!k) return null;
                const unused = k.sessions - k.refunded_sessions;
                return (
                  <li key={r.id} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Badge tone={r.kind === "extend" ? "blue" : "yellow"}>{r.kind === "extend" ? `ขอขยาย ${r.days} วัน` : "ขอคืนเงิน (เปลี่ยนใจ)"}</Badge>
                      <Link href={`/admin/users/${r.client_id}`} className="font-medium hover:underline">{one(k.client)?.full_name}</Link>
                      <span className="text-sm text-muted">กับ {one(k.trainer)?.full_name} · {packLabel(k)} · {k.mode === "mobile" ? `นอกยิม ${k.place_label ?? ""}` : one(k.gym)?.name} · จ่าย {formatDateTime(k.paid_at)} · หมด {k.expires_on ? formatThaiDate(k.expires_on, "short") : "-"} · ยื่น {formatDateTime(r.created_at)}</span>
                    </p>
                    {r.kind === "extend" && (
                      <>
                        <p className="text-sm"><b className="font-medium">{EXTEND_REASONS[r.reason as keyof typeof EXTEND_REASONS] ?? r.reason}:</b> <span className="break-words whitespace-pre-line">{r.note}</span></p>
                        {r.files.length > 0 ? (
                          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{r.files.map((f) => <DocLink key={f.path} path={f.path} kind="medical">{f.name}</DocLink>)}<span className="text-xs text-muted">ข้อมูลสุขภาพ เปิดดูแล้วมีบันทึก</span></p>
                        ) : <p className="text-xs text-muted">ไม่ได้แนบใบรับรองแพทย์</p>}
                        <div className="flex flex-wrap items-end gap-2">
                          <form action={adminDecidePackRequest} className="flex flex-wrap items-end gap-2">
                            <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="outcome" value="approve" />
                            <label className="flex flex-col gap-1 text-xs text-muted">ให้ (วัน)<Input name="days" type="number" inputMode="numeric" min={1} max={GRANT_MAX_DAYS} defaultValue={r.days ?? 14} required className="num h-9 w-24" /></label>
                            <Input name="note" maxLength={300} placeholder="หมายเหตุ (ไม่บังคับ)" className="h-9 w-48" aria-label="หมายเหตุ" />
                            <SubmitButton size="sm">อนุมัติขยายเวลา</SubmitButton>
                          </form>
                        </div>
                      </>
                    )}
                    {r.kind === "refund" && (
                      <>
                        <p className="text-sm">คืนเต็ม <b className="num">{formatTHB(refundAmount({ ...k, travel_fee_satang: k.travel_fee_satang ?? 0 }, unused))}</b> (ส่วนเทรนเนอร์ + ค่าเข้ายิม/ค่าเดินทาง) ยังไม่ได้เทรน · นัดที่จองไว้ถูกยกเลิกแล้ว · เงินแพ็กนี้ถูกพักไว้ เทรนเนอร์และยิมถอนไม่ได้ระหว่างรอ</p>
                        <form action={adminDecidePackRequest} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="outcome" value="approve" />
                          <Input name="note" required minLength={3} maxLength={300} placeholder="เลขอ้างอิงการคืนเงินในระบบชำระเงิน" className="h-9 w-64" aria-label="เลขอ้างอิงการคืนเงิน" />
                          <ConfirmButton message="คืนเงินในระบบชำระเงินแล้วใช่ไหม? แพ็กนี้จะปิดและยอดออกจากเงินของเทรนเนอร์/ยิม" className="h-9 rounded-md bg-green px-3 text-sm font-medium text-on-accent">บันทึกว่าคืนเงินแล้ว</ConfirmButton>
                        </form>
                      </>
                    )}
                    <form action={adminDecidePackRequest} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="request_id" value={r.id} /><input type="hidden" name="outcome" value="reject" />
                      <Input name="note" required minLength={5} maxLength={300} placeholder="เหตุผลที่ไม่อนุมัติ (ลูกค้าเห็น)" className="h-9 w-64" aria-label="เหตุผลที่ไม่อนุมัติ" />
                      <SubmitButton size="sm" variant="secondary">ไม่อนุมัติ</SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-line px-4 py-2 text-xs text-muted">{`สถานะ: ${Object.values(REQUEST_STATUS).join(" / ")} · ขยายได้สูงสุด ${GRANT_MAX_DAYS} วัน เทรนเนอร์ได้แจ้งแค่วันหมดอายุใหม่ ไม่เห็นเหตุผลหรือใบแพทย์`}</p>
        </Panel>
      )}

      <Panel>
        <PanelHeader title={`รอยืนยันตัวตน (${pending.length})`} />
        {pending.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีคำขอค้าง</p> : (
          <ul className="divide-y divide-line">
            {pending.map((p) => (
              <li key={p.trainer_id} className="flex flex-col gap-3 px-4 py-3">
                <p className="text-[15px]"><Link href={`/admin/users/${p.trainer_id}`} className="font-medium hover:underline">{one(p.trainer)?.full_name}</Link> <span className="text-sm text-muted">· ชื่อตามบัตร {p.id_legal_name} · ส่งเมื่อ {formatDateTime(p.updated_at)}</span></p>
                {sp.id === p.trainer_id ? (
                  <div className="flex flex-wrap gap-3">
                    {urls.map((u, i) => <a key={i} href={u} target="_blank" rel="noopener noreferrer"><img src={u} alt={i === 0 ? "บัตรประชาชน" : "เซลฟี่คู่บัตร"} className="h-48 rounded-lg border border-line object-contain" /></a>)}
                  </div>
                ) : <Link href={`/admin/onsite?id=${p.trainer_id}`} className="text-sm font-medium text-brand-ink">ดูรูปบัตรและเซลฟี่ (บันทึกการเปิดดู)</Link>}
                <div className="flex flex-wrap gap-2">
                  <form action={adminReviewId}><input type="hidden" name="trainer_id" value={p.trainer_id} /><input type="hidden" name="outcome" value="verified" /><ConfirmButton message="ชื่อตรงกับบัตรและหน้าในเซลฟี่ตรงกับบัตรแล้วใช่ไหม? รูปจะถูกลบหลังยืนยัน" className="h-9 rounded-md bg-green px-3 text-sm font-medium text-on-accent">ยืนยันตัวตน</ConfirmButton></form>
                  <form action={adminReviewId} className="flex flex-wrap gap-2"><input type="hidden" name="trainer_id" value={p.trainer_id} /><input type="hidden" name="outcome" value="rejected" /><Input name="note" required maxLength={300} placeholder="เหตุผล เช่น รูปไม่ชัด ชื่อไม่ตรง" className="h-9 w-64" aria-label="เหตุผล" /><SubmitButton size="sm" variant="secondary">ส่งกลับให้แก้</SubmitButton></form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title={`ข้อโต้แย้ง (${(disputesRes.data ?? []).length})`} />
        {(disputesRes.data ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มี</p> : (
          <ul className="divide-y divide-line">
            {(disputesRes.data ?? []).map((d) => (
              <li key={d.id as string} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                <p><Badge tone="red">{STATUS_LABEL[d.status as SessionStatus]}</Badge> {formatDateTime(d.starts_at as string)} · {one(d.gym as unknown as { name: string } | null)?.name}</p>
                <p className="text-sm">ลูกค้า {one(d.client as Person)?.full_name} · เทรนเนอร์ {one(d.trainer as Person)?.full_name} · แจ้งเมื่อ {formatDateTime(d.reported_at as string)}</p>
                <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">ข้อโต้แย้ง: {d.dispute_note as string}</p>
                <form action={adminResolveDispute} className="flex flex-wrap gap-2">
                  <input type="hidden" name="session_id" value={d.id as string} />
                  <Select name="outcome" className="h-9 w-56" aria-label="ผล"><option value="keep">ตามที่แจ้ง ({STATUS_LABEL[d.status as SessionStatus]})</option><option value="reverse">{d.status === "no_show_client" ? "ลูกค้ามา: คืนครั้งเข้าแพ็ก" : "เทรนเนอร์มา: นับว่าเทรนแล้ว"}</option></Select>
                  <Input name="note" required maxLength={500} placeholder="เหตุผล (ทั้งสองฝ่ายเห็น)" className="h-9 min-w-0 flex-1" aria-label="เหตุผล" />
                  <SubmitButton size="sm">บันทึกผล</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ราคาพิเศษรายคน (เทรนที่ยิม)" action={<span className="text-xs text-muted">ใช้แทนราคากลาง/ราคาที่ตั้งเอง</span>} />
        <ul className="divide-y divide-line">
          {((profilesRes.data ?? []) as { trainer_id: string; id_status: string; admin_rate: number | null; admin_trial: number | null; admin_note: string | null; listed: boolean; trainer: Person }[]).map((p) => (
            <li key={p.trainer_id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-[15px]">
              <Link href={`/admin/users/${p.trainer_id}`} className="min-w-40 flex-1 font-medium hover:underline">{one(p.trainer)?.full_name}</Link>
              <Badge tone={p.id_status === "verified" ? "green" : p.id_status === "pending" ? "yellow" : "neutral"}>{p.id_status === "verified" ? "ยืนยันแล้ว" : p.id_status === "pending" ? "รอตรวจ" : p.id_status === "rejected" ? "ส่งกลับ" : "ยังไม่ยืนยัน"}</Badge>
              <form action={adminSetOnsitePrice} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="trainer_id" value={p.trainer_id} />
                <Input name="rate" type="number" min={1} defaultValue={p.admin_rate ? p.admin_rate / 100 : ""} placeholder="ต่อครั้ง ฿" className="num h-9 w-28" aria-label="ราคาต่อครั้ง" />
                <Input name="trial" type="number" min={1} defaultValue={p.admin_trial != null ? p.admin_trial / 100 : ""} placeholder="ทดลอง ฿" className="num h-9 w-24" aria-label="ราคาทดลอง" />
                <Input name="note" defaultValue={p.admin_note ?? ""} maxLength={300} placeholder="เหตุผล" className="h-9 w-40" aria-label="เหตุผล" />
                <SubmitButton size="sm" variant="secondary">{p.admin_rate ? "บันทึก" : "ตั้งราคา"}</SubmitButton>
              </form>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">เว้นช่องราคาว่างแล้วกดบันทึก = ยกเลิกราคาพิเศษ และราคารายแพ็กที่อนุมัติไว้ กลับไปใช้ราคากลาง · แพ็กที่ขายไปแล้วไม่เปลี่ยน</p>
      </Panel>

      <Panel>
        <PanelHeader title="แพ็กที่ขายล่าสุด" />
        {(packsRes.data ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {(packsRes.data ?? []).map((k) => (
              <li key={k.id as string} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                <p className="flex flex-wrap gap-x-2">
                  <span className="font-medium">{one(k.client as Person)?.full_name}</span>
                  <span className="text-sm text-muted">กับ {one(k.trainer as Person)?.full_name} · {one(k.gym as unknown as { name: string } | null)?.name} · {packLabel(k as { kind: string; sessions: number })}{(k.refunded_sessions as number) ? ` (คืนแล้ว ${k.refunded_sessions} ${k.kind === "monthly" ? "เดือน" : "ครั้ง"})` : ""} · <span className="num">{formatTHB(k.total_satang as number)}</span> · จ่าย {formatDateTime(k.paid_at as string)} · ถึง {k.expires_on ? formatThaiDate(k.expires_on as string, "short") : "-"}</span>
                </p>
                <details>
                  <summary className="cursor-pointer text-sm text-muted">{k.kind === "monthly" ? "คืนเดือนที่ยังไม่เริ่ม / ขยายวัน" : "คืนครั้งที่ไม่ได้ใช้ / ขยายวัน"}</summary>
                  <div className="mt-2 flex flex-wrap gap-3">
                    <form action={adminRefundSessions} className="flex flex-wrap gap-2">
                      <input type="hidden" name="pack_id" value={k.id as string} />
                      <Input name="sessions" type="number" min={1} max={k.sessions as number} required placeholder={k.kind === "monthly" ? "จำนวนเดือน" : "จำนวนครั้ง"} className="num h-9 w-28" aria-label={k.kind === "monthly" ? "จำนวนเดือนที่คืน" : "จำนวนครั้งที่คืน"} />
                      <Input name="note" required maxLength={200} placeholder="เลขอ้างอิงคืนเงินใน Beam" className="h-9 w-52" aria-label="เหตุผล" />
                      <ConfirmButton message="คืนเงินใน Beam แล้วใช่ไหม? ครั้งที่คืนจะจองไม่ได้ และยอดออกจากเงินของเทรนเนอร์/ยิม" className="h-9 rounded-md border border-line px-3 text-sm font-medium text-red">บันทึกคืน</ConfirmButton>
                    </form>
                    <form action={adminExtendPack} className="flex flex-wrap gap-2">
                      <input type="hidden" name="pack_id" value={k.id as string} />
                      <Input name="days" type="number" min={1} max={180} required placeholder="วัน" className="num h-9 w-20" aria-label="ขยายกี่วัน" />
                      <SubmitButton size="sm" variant="secondary">ขยาย</SubmitButton>
                    </form>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
