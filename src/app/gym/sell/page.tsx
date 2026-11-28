import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { formatTHB } from "@/lib/format";
import { cardPaysOffAt, KIND_LABEL, KIND_RULES, memberFor, net, POLICY, type GymProduct, type GymProductKind, type TrainerPolicy } from "@/lib/gym";
import { gymSaveProduct, gymSaveSettings, gymSetOwnTrainer } from "@/actions/gym";
import { todayISO } from "@/lib/dates";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ขายในแอป" };

const KINDS: GymProductKind[] = ["day", "member", "trainer", "pt"];

function ProductForm({ p, kind }: { p?: GymProduct; kind?: GymProductKind }) {
  const k = p?.kind ?? kind ?? "day";
  return (
    <form action={gymSaveProduct} className="flex flex-col gap-3 p-4">
      {p && <input type="hidden" name="product_id" value={p.id} />}
      {p ? <input type="hidden" name="kind" value={p.kind} /> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!p && (
          <Label>
            ประเภท
            <Select name="kind" defaultValue={k}>
              {KINDS.map((x) => <option key={x} value={x}>{KIND_LABEL[x]}</option>)}
            </Select>
          </Label>
        )}
        <Label>ชื่อที่ลูกค้าเห็น<Input name="name" defaultValue={p?.name} minLength={2} maxLength={60} required placeholder="เช่น สมาชิก 1 เดือน" /></Label>
        <Label>ราคา (บาท)<Input name="price" type="number" min={1} max={100000} step="1" defaultValue={p ? p.price_satang / 100 : ""} required className="num" /></Label>
        <Label hint={p ? KIND_RULES[k].hint : "บัตรรายวัน: ใช้ภายใน · สมาชิก/บัตรเทรนเนอร์: ระยะเวลา · PT: ใช้ภายใน"}>จำนวนวัน<Input name="days" type="number" min={1} max={400} defaultValue={p?.days ?? KIND_RULES[k].defaultDays} required className="num" /></Label>
        {(!p || p.kind === "pt") && <Label hint="เฉพาะ PT">จำนวนครั้ง<Input name="entries" type="number" min={1} max={100} defaultValue={p?.entries ?? 10} className="num" /></Label>}
      </div>
      <Label hint="ไม่ใส่ก็ได้ เช่น รวมผ้าเช็ดตัว">รายละเอียดสั้น<Input name="note" defaultValue={p?.note ?? ""} maxLength={200} /></Label>
      <div className="flex flex-wrap items-end gap-4">
        <Label>ลำดับ<Input name="sort" type="number" min={0} max={999} defaultValue={p?.sort ?? 0} className="num w-20" /></Label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" name="active" defaultChecked={p?.active ?? true} className="size-4" /> เปิดขาย</label>
        <SubmitButton size="sm">{p ? "บันทึก" : "เพิ่มรายการ"}</SubmitButton>
      </div>
    </form>
  );
}

export default async function GymSellPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { gym } = await requireGymStaff();
  const sp = await searchParams;
  const owner = gym.role === "owner";
  const db = createAdminClient();
  const month = todayISO().slice(0, 7);
  const [{ data }, cfg, { data: slotRows }, ownRes, sessRes, { data: planCards }] = await Promise.all([
    db.from("gym_products").select("id, gym_id, kind, name, note, price_satang, days, entries, active, sort").eq("gym_id", gym.id).order("kind").order("sort").order("price_satang"),
    getPricing(),
    // the trainers teaching here, the gym's own ones, and this month's sessions here (README 6.39)
    db.from("trainer_slots").select("trainer_id, trainer:profiles!trainer_slots_trainer_id_fkey(full_name)").eq("gym_id", gym.id),
    db.from("gym_trainers").select("trainer_id").eq("gym_id", gym.id),
    db.from("onsite_sessions").select("trainer_id, status, trainer_entry_satang, pack:session_packs(venue_fee_satang, gym_fee_pct)").eq("gym_id", gym.id).gte("starts_at", `${month}-01T00:00:00+07:00`).in("status", ["booked", "done", "late_cancel", "no_show_client"]),
    db.from("gym_orders").select("price_satang, fee_pct").eq("gym_id", gym.id).eq("provider", "onsite_pack").eq("status", "paid").gte("paid_at", `${month}-01T00:00:00+07:00`),
  ]);
  const products = (data ?? []) as GymProduct[];
  const g = cfg.gym;
  const dayPass = products.filter((p) => p.kind === "day" && p.active && p.entries === 1).sort((a, b) => a.price_satang - b.price_satang)[0] ?? null;
  const month1 = memberFor(products, 1);
  const own = new Set(ownRes.error ? [] : (ownRes.data ?? []).map((r) => r.trainer_id as string));
  const teachers = [...new Map((slotRows ?? []).map((r) => [r.trainer_id as string, ((Array.isArray(r.trainer) ? r.trainer[0] : r.trainer) as { full_name: string } | null)?.full_name ?? "เทรนเนอร์"])).entries()];
  type SessRow = { trainer_id: string; trainer_entry_satang?: number; pack: { venue_fee_satang: number; gym_fee_pct: number | null } | { venue_fee_satang: number; gym_fee_pct: number | null }[] | null };
  const sessions = (sessRes.error ? [] : sessRes.data ?? []) as SessRow[];
  const packOf = (r: SessRow) => (Array.isArray(r.pack) ? r.pack[0] : r.pack);
  const fromClients = sessions.reduce((a, r) => { const k = packOf(r); return k?.venue_fee_satang ? { n: a.n + 1, v: a.v + net(k.venue_fee_satang, Number(k.gym_fee_pct ?? g.feePct)) } : a; }, { n: 0, v: 0 });
  const fromTrainers = sessions.reduce((a, r) => (r.trainer_entry_satang ? { n: a.n + 1, v: a.v + net(r.trainer_entry_satang, Number(packOf(r)?.gym_fee_pct ?? g.feePct)) } : a), { n: 0, v: 0 });
  const fromPlans = (planCards ?? []).reduce((a, o) => ({ n: a.n + 1, v: a.v + net(o.price_satang as number, Number(o.fee_pct ?? g.feePct)) }), { n: 0, v: 0 });
  const paysOff = cardPaysOffAt(dayPass?.price_satang ?? 0, gym.trainer_policy === "pass" ? products.find((p) => p.kind === "trainer" && p.active) ?? null : products.find((p) => p.kind === "member" && p.active && p.days >= 28 && p.days <= 31) ?? null);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ขายในแอป" description={`ฟิตเป้าหักค่าธรรมเนียม ${g.feePct}% ของยอดขายในแอป ถอนได้หลังลูกค้าจ่าย ${g.holdDays} วัน แอดมินโอนเข้าบัญชีของยิม`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {!owner && <p className="rounded-[16px] bg-surface-2 px-4 py-2.5 text-[15px] text-muted">เจ้าของยิมเป็นคนแก้ราคาและนโยบาย หน้านี้พนักงานดูได้อย่างเดียว</p>}

      {/* what the gym earns from trainers bringing clients (README 6.39): one price for everyone */}
      <Panel>
        <PanelHeader title={`ยิมได้จากเทรนเนอร์เดือนนี้ ${formatTHB(fromClients.v + fromTrainers.v + fromPlans.v)}`} />
        <ul className="divide-y divide-line text-[15px]">
          <li className="flex items-start justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block font-medium">บัตร 1 วันของลูกค้า</span><span className="block text-sm text-muted">ลูกค้าที่ยังไม่เป็นสมาชิกมากับเทรนเนอร์ รวมครั้งทดลอง จ่ายบัตร 1 วันของยิมทุกครั้ง (รวมในราคาที่ลูกค้าจ่ายในแอป)</span></span><span className="num shrink-0 text-right"><span className="block font-semibold">{formatTHB(fromClients.v)}</span><span className="text-xs text-muted">{fromClients.n} ครั้ง</span></span></li>
          <li className="flex items-start justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block font-medium">บัตร 1 วันของเทรนเนอร์</span><span className="block text-sm text-muted">เทรนเนอร์ข้างนอกที่ยังไม่เป็นสมาชิก ระบบหักบัตร 1 วันจากรายได้เขาให้ยิมทุกครั้งที่สอนที่นี่</span></span><span className="num shrink-0 text-right"><span className="block font-semibold">{formatTHB(fromTrainers.v)}</span><span className="text-xs text-muted">{fromTrainers.n} ครั้ง</span></span></li>
          <li className="flex items-start justify-between gap-3 px-4 py-2.5"><span className="min-w-0"><span className="block font-medium">สมาชิกจากเหมารายเดือน</span><span className="block text-sm text-muted">ลูกค้าเหมาเดือนกับเทรนเนอร์ได้เป็นสมาชิกยิมตามราคาสมาชิกของยิม (ได้บัตรสแกนที่เคาน์เตอร์)</span></span><span className="num shrink-0 text-right"><span className="block font-semibold">{formatTHB(fromPlans.v)}</span><span className="text-xs text-muted">{fromPlans.n} คน</span></span></li>
        </ul>
        <div className="flex flex-col gap-1.5 border-t border-line px-4 py-3 text-sm">
          {dayPass
            ? <p>บัตร 1 วันตอนนี้ <span className="num font-semibold">{formatTHB(dayPass.price_satang)}</span> ({dayPass.name}) ใช้ทั้งลูกค้าทั่วไป ลูกค้าที่มากับเทรนเนอร์ และเทรนเนอร์ข้างนอกที่ยังไม่เป็นสมาชิก · แก้ราคาที่ “{KIND_LABEL.day}” ด้านล่าง{paysOff ? ` · เทรนเนอร์สอนเกิน ${paysOff} ครั้ง/เดือน สมัครสมาชิกคุ้มกว่า` : ""}</p>
            : <p className="rounded-[16px] bg-yellow-soft px-3 py-2">ยังไม่มีบัตร 1 วันที่เปิดขาย ลูกค้าและเทรนเนอร์ที่มาเทรนที่นี่จึงยังไม่ต้องจ่ายค่าเข้า เพิ่ม “{KIND_LABEL.day}” (ใช้ได้ 1 ครั้ง) ด้านล่าง</p>}
          {cfg.monthly.on && !month1 && <p className="rounded-[16px] bg-yellow-soft px-3 py-2">ยังไม่มีสมาชิกที่เปิดขาย ลูกค้าจึงยังซื้อแพ็กเหมาเดือนกับเทรนเนอร์ที่ยิมนี้ไม่ได้ เพิ่ม “{KIND_LABEL.member}” ด้านล่าง</p>}
          <p className="text-xs text-muted">หักค่าธรรมเนียม {g.feePct}% แล้ว · เทรนเนอร์ที่เป็นสมาชิก (หรือมีบัตรเทรนเนอร์) จ่ายค่าสมาชิกให้ยิมแล้ว ไม่เสียต่อครั้ง · เทรนเนอร์ประจำยิมไม่เสีย</p>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="เทรนเนอร์ข้างนอกและการขาย" action={gym.paused ? <Badge tone="yellow">ปิดขายชั่วคราว</Badge> : <Badge tone="green">เปิดขาย</Badge>} />
        <form action={gymSaveSettings} className="flex flex-col gap-4 p-4">
          <fieldset className="flex flex-col gap-2" disabled={!owner}>
            <legend className="mb-1 text-sm font-medium">เทรนเนอร์ข้างนอกที่พาลูกค้ามาเทรนที่ยิม</legend>
            {(Object.keys(POLICY) as TrainerPolicy[]).map((k) => (
              <label key={k} className={`flex gap-3 rounded-[16px] border p-3 ${gym.trainer_policy === k ? "border-brand bg-brand-soft/40" : "border-line"}`}>
                <input type="radio" name="trainer_policy" value={k} defaultChecked={gym.trainer_policy === k} className="mt-1 size-4" />
                <span><span className="font-semibold">{POLICY[k].short} {POLICY[k].label}</span><span className="block text-sm text-muted">{POLICY[k].body}</span></span>
              </label>
            ))}
            <p className="text-xs text-muted">เลือก (ข) แล้วอย่าลืมเพิ่ม “บัตรเทรนเนอร์” ด้านล่าง · ไม่ว่าแบบไหน ลูกค้าที่ยังไม่เป็นสมาชิกจ่ายบัตร 1 วันของตัวเอง</p>
          </fieldset>
          <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="paused" defaultChecked={gym.paused} disabled={!owner} className="size-4" /> ปิดการขายชั่วคราว (บัตรที่ขายแล้วยังใช้ได้)</label>
          {owner && <div><SubmitButton size="sm">บันทึก</SubmitButton></div>}
        </form>
      </Panel>

      {teachers.length > 0 && (
        <Panel>
          <PanelHeader title="เทรนเนอร์ที่สอนที่ยิมนี้" />
          <ul className="divide-y divide-line">
            {teachers.map(([id, name]) => (
              <li key={id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 font-medium">{name}</span>
                {own.has(id) ? <Badge tone="blue">เทรนเนอร์ประจำยิม · ไม่เสียค่าเข้า</Badge> : <Badge tone="neutral">เทรนเนอร์ข้างนอก</Badge>}
                {owner && (
                  <form action={gymSetOwnTrainer}>
                    <input type="hidden" name="trainer_id" value={id} />
                    <input type="hidden" name="on" value={own.has(id) ? "0" : "1"} />
                    <SubmitButton size="sm" variant="secondary">{own.has(id) ? "เอาออกจากประจำยิม" : "ตั้งเป็นประจำยิม"}</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">เทรนเนอร์ประจำยิม = เทรนเนอร์ของยิมเอง (ยิมเลือก) สอนที่นี่ไม่เสียค่าเข้า แม้ยิมเลือก (ค) ไม่รับเทรนเนอร์ข้างนอก · ลูกค้าของเขาที่ยังไม่เป็นสมาชิกยังจ่ายบัตร 1 วันตามปกติ</p>
        </Panel>
      )}

      {KINDS.map((k) => {
        const items = products.filter((p) => p.kind === k);
        if (!items.length) return null;
        return (
          <Panel key={k}>
            <PanelHeader title={KIND_LABEL[k]} action={k === "trainer" && gym.trainer_policy !== "pass" ? <span className="text-xs text-muted">ขายเมื่อเลือก (ข)</span> : null} />
            <ul className="divide-y divide-line">
              {items.map((p) => (
                <li key={p.id}>
                  {owner ? (
                    <details>
                      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3">
                        <span className="font-medium">{p.name}</span>
                        <span className="num text-muted">{formatTHB(p.price_satang)} · {p.days} วัน{p.entries && p.kind === "pt" ? ` · ${p.entries} ครั้ง` : ""}</span>
                        {!p.active && <Badge tone="neutral">ปิดขาย</Badge>}
                        <span className="ml-auto text-sm font-medium text-brand-ink">แก้ไข</span>
                      </summary>
                      <div className="border-t border-line"><ProductForm p={p} /></div>
                    </details>
                  ) : (
                    <p className="flex flex-wrap gap-2 px-4 py-3"><span className="font-medium">{p.name}</span><span className="num text-muted">{formatTHB(p.price_satang)} · {p.days} วัน</span>{!p.active && <Badge tone="neutral">ปิดขาย</Badge>}</p>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        );
      })}

      {owner && (
        <Panel>
          <details open={products.length === 0}>
            <summary className="cursor-pointer px-4 py-3 font-semibold">+ เพิ่มรายการขาย</summary>
            <div className="border-t border-line"><ProductForm /></div>
            <ul className="flex flex-col gap-1 border-t border-line px-4 py-3 text-xs text-muted">
              {KINDS.map((k) => <li key={k}><span className="font-medium text-ink">{KIND_LABEL[k]}:</span> {KIND_RULES[k].hint}</li>)}
              <li>ช่วงราคาที่ฟิตเป้ากำหนด: บัตรรายวัน {formatTHB(g.passMin)}–{formatTHB(g.passMax)} · สมาชิกอย่างน้อย {formatTHB(g.memberMin)}</li>
            </ul>
          </details>
        </Panel>
      )}
    </div>
  );
}
