import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime, formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { getSwitches } from "@/lib/switches";
import { currentPlans } from "@/lib/trainer-v2-data";
import { PLAN_LABEL, type Usage } from "@/lib/trainer-v2";
import { MembershipView } from "@/components/membership/membership-view";
import { adminSetOrigin } from "@/actions/seats";
import { adminSetSwitch } from "@/actions/switches";
import { adminApproveTransfer, adminRejectTransfer } from "@/actions/transfer";
import { adminApproveTrainerV2, adminSetLaunch } from "@/actions/trainer-v2-admin";
import { AdminNotice } from "@/components/admin/notice";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { buttonClass } from "@/components/ui/button";
import { one } from "@/lib/one";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "สมาชิกเทรนเนอร์" };

const bp = (n: number) => `${(n / 100).toFixed(n % 100 ? 1 : 0)}%`;
const baht = (s: number | null | undefined) => (s == null ? "" : String(Number(s) / 100));

/**
 * สมาชิกเทรนเนอร์ for the admin (README 6.68, 6.71): turn it on or off, approve the prices and the fee policy, set the
 * launch price (ผู้ก่อตั้ง), approve trainers' payments (their transfer slips), see who is a member, decide where a
 * client came from, and preview the trainer's page.
 */
export default async function AdminTrainerV2Page({ searchParams }: { searchParams: Promise<{ term?: string; ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const [plans, pol, sw, counts, slipRows, memberRows] = await Promise.all([
    currentPlans(),
    db.from("fee_policy_versions").select("*").order("version", { ascending: false }),
    getSwitches(),
    Promise.all([
      db.from("trainer_saas_subscriptions").select("id", { count: "exact", head: true }).eq("status", "active"),
      db.from("trainer_client_seats").select("id", { count: "exact", head: true }).eq("kind", "connected").eq("status", "active"),
      db.from("order_quotes").select("id", { count: "exact", head: true }).eq("classification", "review").is("used_at", null),
    ]),
    db.from("transfer_slips").select("id, target_id, payer_id, amount_satang, slip_path, created_at, payer:profiles!transfer_slips_payer_id_fkey(full_name)").eq("kind", "saas").eq("status", "submitted").order("created_at").limit(50),
    db.from("trainer_saas_subscriptions").select("id, term, founding, current_period_end, cancel_at_period_end, trainer:profiles!trainer_saas_subscriptions_trainer_id_fkey(full_name), plan:trainer_saas_plan_versions(plan_key)").eq("status", "active").order("current_period_end").limit(200),
  ]);
  const { data: reviewRows } = await db.from("trainer_client_origins")
    .select("trainer_id, client_id, evidence, created_at, trainer:profiles!trainer_client_origins_trainer_id_fkey(full_name), client:profiles!trainer_client_origins_client_id_fkey(full_name)")
    .eq("origin", "review").order("created_at").limit(50);
  const reviews = (reviewRows ?? []) as unknown as { trainer_id: string; client_id: string; created_at: string; trainer: { full_name: string } | null; client: { full_name: string } | null }[];
  if (!plans) return <p className="rounded-[10px] bg-yellow-soft px-4 py-3">ยังไม่ได้รันไฟล์ SQL 20261220000000_trainer_v2_p0.sql ถึง 20261222000000_own_members_launch.sql</p>;
  const sample: Usage = { plan: "free", plan_version: 1, plan_status: plans[0]?.status ?? "draft", roster: { used: 12, limit: plans.find((p) => p.plan_key === "free")?.roster_limit ?? 20 }, connected: { used: 4, reserved: 0, limit: plans.find((p) => p.plan_key === "free")?.connected_limit ?? 5 }, marketplace: 2, storage_mb: 500 };
  const [subs, seats, review] = counts.map((c) => c.count ?? 0);
  const policy = (pol.data ?? [])[0] as { status: string } | undefined;
  const needApprove = plans.some((p) => p.status !== "approved") || policy?.status !== "approved";
  // slips for trainer plans: the invoice says which plan; a short-lived link to look at the picture
  const slips = (slipRows.data ?? []) as unknown as { id: string; target_id: string; amount_satang: number; slip_path: string; created_at: string; payer: { full_name: string } | { full_name: string }[] | null }[];
  const invs = slips.length ? ((await db.from("trainer_saas_invoices").select("id, term, list_price_satang, plan:trainer_saas_plan_versions(plan_key)").in("id", slips.map((s) => s.target_id))).data ?? []) as unknown as { id: string; term: string; list_price_satang: number | null; plan: { plan_key: string } | { plan_key: string }[] | null }[] : [];
  const urls = new Map(await Promise.all(slips.map(async (s) => [s.id, (await db.storage.from("pay-slips").createSignedUrl(s.slip_path, 900)).data?.signedUrl ?? null] as const)));
  const members = (memberRows.data ?? []) as unknown as { id: string; term: string; founding: boolean; current_period_end: string; cancel_at_period_end: boolean; trainer: { full_name: string } | { full_name: string }[] | null; plan: { plan_key: string } | { plan_key: string }[] | null }[];
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สมาชิกเทรนเนอร์" description="เปิด/ปิดการใช้งาน อนุมัติราคา ตั้งราคาผู้ก่อตั้ง และอนุมัติการชำระค่าสมาชิกของเทรนเนอร์" action={<Link href="/admin/pricing" className="text-sm font-medium text-brand-ink">ราคาค่าเทรน</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel className="flex flex-wrap items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">การใช้งานสมาชิกเทรนเนอร์ {sw.trainer_v2 ? <Badge tone="green">เปิดอยู่</Badge> : <Badge tone="neutral">ปิดอยู่</Badge>}</p>
          <p className="text-sm text-muted">{sw.trainer_v2 ? "เทรนเนอร์เห็นหน้าสมาชิกและซื้อแพ็กได้ ลูกค้าที่เชื่อมแอปกับโค้ชไม่ต้องซื้อแพ็กเกจ" : "ทุกอย่างทำงานแบบเดิม ข้อมูลสมาชิกยังอยู่ครบ"}{needApprove ? " · อนุมัติราคาก่อนจึงเปิดได้" : ""}</p>
        </div>
        <form action={adminSetSwitch}>
          <input type="hidden" name="key" value="trainer_v2" /><input type="hidden" name="enabled" value={sw.trainer_v2 ? "off" : "on"} /><input type="hidden" name="back" value="/admin/trainer-v2" />
          {sw.trainer_v2
            ? <ConfirmButton message="ปิดสมาชิกเทรนเนอร์? เทรนเนอร์จะไม่เห็นเมนูสมาชิก และลูกค้าที่เชื่อมแอปจะกลับไปต้องซื้อแพ็กเกจ (ข้อมูลไม่หาย)" className={buttonClass("secondary", "md")}>ปิดใช้งาน</ConfirmButton>
            : <SubmitButton disabled={needApprove}>เปิดใช้งาน</SubmitButton>}
        </form>
      </Panel>

      {needApprove && (
        <Panel className="flex flex-wrap items-center gap-3 border-yellow p-4">
          <p className="min-w-0 flex-1 text-[15px]"><b>ราคายังเป็นร่าง</b> · กดอนุมัติเมื่อพร้อมขายจริง (บันทึกว่าใครอนุมัติเมื่อไร) ราคาที่อนุมัติแล้วเปลี่ยนได้ด้วยเวอร์ชันใหม่เท่านั้น</p>
          <form action={adminApproveTrainerV2}><ConfirmButton message="อนุมัติราคา FREE / COACH / PRO และอัตราค่าคอมตามที่แสดง?" className={buttonClass("primary", "md")}>อนุมัติราคาและค่าคอม</ConfirmButton></form>
        </Panel>
      )}

      <Panel>
        <PanelHeader title={`รออนุมัติการชำระค่าสมาชิก (${slips.length})`} action={<span className="text-xs text-muted">ตรวจยอดเข้าบัญชีกับสลิปก่อนกด</span>} />
        {slips.length === 0 ? <div className="p-4"><EmptyState title="ไม่มีรายการรอ" body="เทรนเนอร์แนบสลิปแล้วรายการจะขึ้นที่นี่ และที่ หลังบ้าน → รับโอนเงิน" /></div> : (
          <ul className="divide-y divide-line">
            {slips.map((s) => {
              const inv = invs.find((i) => i.id === s.target_id), plan = one(inv?.plan ?? null)?.plan_key ?? "";
              const url = urls.get(s.id);
              return (
                <li key={s.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {url ? <a href={url} target="_blank" rel="noreferrer" className="shrink-0"><img src={url} alt="สลิป" className="h-16 w-12 rounded-md border border-line object-cover" /></a> : <span className="grid h-16 w-12 place-items-center rounded-md border border-line text-[10px] text-muted">สลิป</span>}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{one(s.payer)?.full_name ?? "เทรนเนอร์"} · {plan.toUpperCase()} {inv?.term === "year" ? "1 ปี" : "1 เดือน"}</p>
                      <p className="num text-xs text-muted">{formatTHB(s.amount_satang)}{inv?.list_price_satang && Number(inv.list_price_satang) !== s.amount_satang ? ` (ราคาผู้ก่อตั้ง ปกติ ${formatTHB(Number(inv.list_price_satang))})` : ""} · แนบ {formatDateTime(s.created_at)}</p>
                    </div>
                    <form action={adminApproveTransfer}><input type="hidden" name="slip_id" value={s.id} /><input type="hidden" name="back" value="/admin/trainer-v2" /><SubmitButton size="sm" variant="success">อนุมัติ</SubmitButton></form>
                  </div>
                  <form action={adminRejectTransfer} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="slip_id" value={s.id} /><input type="hidden" name="back" value="/admin/trainer-v2" />
                    <Input name="reason" placeholder="ไม่ผ่าน? เหตุผล เช่น ยอดไม่เข้า" className="min-w-0 flex-1" minLength={3} required />
                    <SubmitButton size="sm" variant="ghost">ส่งกลับ</SubmitButton>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="ราคาแพ็กและราคาผู้ก่อตั้ง" />
          <ul className="divide-y divide-line text-sm">
            {plans.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-16 font-semibold">{PLAN_LABEL[p.plan_key]}</span>
                  <span className="num min-w-0 flex-1">{p.plan_key === "free" ? "ฟรี" : `${formatTHB(p.monthly_satang)}/ด. · ${formatTHB(p.annual_satang)}/ปี`} · ออนไลน์ {p.connected_limit} · ออนไซด์ {p.roster_limit ?? "ไม่จำกัด"}</span>
                  <Badge tone={p.status === "approved" ? "green" : "yellow"}>v{p.version} {p.status === "approved" ? "อนุมัติ" : "ร่าง"}</Badge>
                </div>
                {p.plan_key !== "free" && (
                  <form action={adminSetLaunch} className="grid grid-cols-2 gap-2 rounded-[10px] bg-surface-2 p-3 sm:grid-cols-4">
                    <input type="hidden" name="plan_version_id" value={p.id} />
                    <label className="flex flex-col gap-1 text-xs">ผู้ก่อตั้ง/ปี (บาท)<Input name="launch_annual" defaultValue={baht(p.launch_annual_satang)} inputMode="decimal" className="num" /></label>
                    <label className="flex flex-col gap-1 text-xs">ผู้ก่อตั้ง/เดือน<Input name="launch_monthly" defaultValue={baht(p.launch_monthly_satang)} inputMode="decimal" className="num" placeholder="ไม่มี" /></label>
                    <label className="flex flex-col gap-1 text-xs">จำนวนสิทธิ์<Input name="launch_limit" defaultValue={p.launch_limit ?? ""} inputMode="numeric" className="num" placeholder="ไม่จำกัด" /></label>
                    <label className="flex flex-col gap-1 text-xs">ถึงวันที่<Input type="date" name="launch_ends_on" defaultValue={p.launch_ends_on ?? ""} /></label>
                    <label className="col-span-2 inline-flex items-center gap-2 text-xs"><input type="checkbox" name="launch_locked" defaultChecked={!!p.launch_locked} className="size-4" /> ล็อกราคานี้ตลอดที่ต่ออายุ (ปิด = ใช้ปีแรกเท่านั้น)</label>
                    <p className="num col-span-2 self-center text-xs text-muted sm:col-span-1">ใช้ไป {p.launch_used ?? 0}{p.launch_limit ? `/${p.launch_limit}` : ""}</p>
                    <SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <PanelHeader title="ค่าคอม Hybrid" />
          <ul className="divide-y divide-line text-sm">
            {(pol.data ?? []).map((f) => (
              <li key={f.id as string} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="num min-w-0 flex-1">ลูกค้าของโค้ช {bp(f.byo_bps)} · ทดลอง {bp(f.trial_bps)} · แพ็กแรก {bp(f.first_bps)} · ต่อแพ็ก {bp(f.repeat_bps)} · ที่มา {f.attribution_days} วัน · ค่ารับชำระ: {f.gateway_fee_payer === "trainer" ? "โค้ชจ่าย" : f.gateway_fee_payer ?? "โค้ชจ่าย"}</span>
                <Badge tone={f.status === "approved" ? "green" : "yellow"}>v{f.version} {f.status === "approved" ? "อนุมัติ" : "ร่าง"}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title={`สมาชิกที่ใช้อยู่ (${subs})`} action={<span className="num text-xs text-muted">ลูกค้าเชื่อมแอป {seats} · ค่าคอมรอตรวจที่มา {review}</span>} />
        {members.length === 0 ? <div className="p-4"><EmptyState title="ยังไม่มีสมาชิกแบบชำระเงิน" /></div> : (
          <ul className="divide-y divide-line text-sm">
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 font-medium">{one(m.trainer)?.full_name ?? "เทรนเนอร์"}</span>
                <Badge tone="blue">{(one(m.plan)?.plan_key ?? "").toUpperCase()}</Badge>
                {m.founding && <Badge tone="green">ผู้ก่อตั้ง</Badge>}
                <span className="num text-muted">ถึง {formatThaiDate(m.current_period_end.slice(0, 10), "short")}{m.cancel_at_period_end ? " · ไม่ต่อ" : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {reviews.length > 0 && (
        <Panel>
          <PanelHeader title={`ที่มาของลูกค้ารอตรวจ (${reviews.length})`} action={<span className="text-xs text-muted">เคยซื้อผ่านแพลตฟอร์มก่อนโค้ชเชิญ</span>} />
          <ul className="divide-y divide-line">
            {reviews.map((r) => (
              <li key={r.trainer_id + r.client_id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1"><b>{one(r.trainer)?.full_name ?? "เทรนเนอร์"}</b> · {one(r.client)?.full_name ?? "ลูกค้า"}</span>
                {(["byo", "marketplace"] as const).map((o) => (
                  <form key={o} action={adminSetOrigin}>
                    <input type="hidden" name="trainer_id" value={r.trainer_id} /><input type="hidden" name="client_id" value={r.client_id} /><input type="hidden" name="origin" value={o} />
                    <SubmitButton size="sm" variant="secondary">{o === "byo" ? "ลูกค้าของโค้ชเอง (0%)" : "จากแพลตฟอร์ม (10/5%)"}</SubmitButton>
                  </form>
                ))}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <h2 className="text-lg font-semibold">ตัวอย่างหน้าที่เทรนเนอร์จะเห็น</h2>
      <div className="rounded-[18px] border-2 border-dashed border-line p-3 md:p-5"><MembershipView plans={plans} usage={sample} term={sp.term === "year" ? "year" : "month"} preview /></div>
    </div>
  );
}
