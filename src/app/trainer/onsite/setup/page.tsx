import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricing } from "@/lib/pricing-data";
import { sessionPrice } from "@/lib/pricing";
import { loadRank, RANKS } from "@/lib/rank";
import { formatTHB } from "@/lib/format";
import { POLICY } from "@/lib/gym";
import { DOW, hhmm } from "@/lib/onsite";
import { accessOn, activeGyms, onsiteProfile, trainerGymOrders, trainerStaffGyms, trainerSlots } from "@/lib/onsite-data";
import { formatThaiDate, todayISO } from "@/lib/dates";
import { removeGymHours, saveGymHours, saveMobileService, saveOnsiteProfile, savePrepDefaults } from "@/actions/onsite";
import { DEFAULT_PREP, PREP_BASE_MAX } from "@/lib/session-prep";
import { OnsiteTabs } from "@/components/onsite/tabs";
import { AdminNotice } from "@/components/admin/notice";
import { Icon3D } from "@/components/brand";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { CoachBasicsForm } from "@/components/coach/basics-form";
import { coachCard, loadCoachPage } from "@/lib/coach-data";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ยิม เวลา ราคา" };

function HoursForm({ gymId, slots, gyms }: { gymId?: string | "mobile"; slots: { dow: number; start_min: number; end_min: number }[]; gyms?: { id: string; name: string }[] }) {
  return (
    <form action={saveGymHours} className="flex flex-col gap-2 p-4">
      {gymId ? <input type="hidden" name="gym_id" value={gymId} /> : (
        <Label>ยิม<Select name="gym_id" required defaultValue="">{[<option key="" value="" disabled>เลือกยิม</option>, ...(gyms ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)]}</Select></Label>
      )}
      <div className="grid gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => {
          const s = slots.find((x) => x.dow === d);
          return (
            <div key={d} className="flex flex-wrap items-center gap-2 text-[15px]">
              <label className="flex w-28 items-center gap-2"><input type="checkbox" name={`on_${d}`} defaultChecked={!!s} className="size-4" />{DOW[d]}</label>
              <Input name={`start_${d}`} type="time" step={1800} defaultValue={s ? hhmm(s.start_min) : "07:00"} className="num h-9 w-36" aria-label={`เริ่ม ${DOW[d]}`} />
              <span className="text-muted">–</span>
              <Input name={`end_${d}`} type="time" step={1800} defaultValue={s ? hhmm(s.end_min) : "11:00"} className="num h-9 w-36" aria-label={`เลิก ${DOW[d]}`} />
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">นัดเริ่มตรงชั่วโมง ครั้งละ 60 นาที เวลาห้ามซ้อนกับยิมอื่น (1 วันมีได้ 1 ช่วงต่อยิม)</p>
      <div><SubmitButton size="sm">{gymId ? "บันทึกเวลา" : "เพิ่มยิม"}</SubmitButton></div>
    </form>
  );
}

export default async function OnsiteSetupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const sp = await searchParams;
  const db = createAdminClient();
  const [p, slots, gyms, orders, cfg, standing, asks, staff] = await Promise.all([
    onsiteProfile(me.id), trainerSlots(me.id), activeGyms(), trainerGymOrders(me.id), getPricing(), loadRank(db, me.id, "onsite"),
    db.from("coach_profile_requests").select("changes").eq("trainer_id", me.id).eq("kind", "price").eq("status", "pending").maybeSingle(),
    trainerStaffGyms(me.id),
  ]);
  // the trainer's own page words and cover, live at once (README 6.43)
  const [page, card] = await Promise.all([loadCoachPage(db, me.id), coachCard(me.id)]);
  const waitingAsk = asks.data as { changes: { rate: number } } | null;
  const ranks = ["bronze", "silver", "gold", "platinum"];
  const mayOwn = cfg.session.ownFrom !== "none" && ranks.indexOf(standing.rank) >= ranks.indexOf(cfg.session.ownFrom);
  const own = p?.own_rate != null ? { rate: p.own_rate, trial: p.own_trial ?? 0 } : null;
  const special = p?.admin_rate != null ? { rate: p.admin_rate, trial: p.admin_trial ?? 0 } : null;
  const price = sessionPrice(cfg, standing.rank, own, special);
  const mine = [...new Set(slots.map((s) => s.gym_id))].filter((id): id is string => !!id).map((id) => gyms.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g);
  const pickable = gyms.filter((g) => !mine.some((m) => m.id === g.id) && !(g.partner && g.trainer_policy === "closed" && !staff.has(g.id)));
  const today = todayISO();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ยิม เวลา และราคา" />
      <OnsiteTabs here="/trainer/onsite/setup" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel>
        <PanelHeader title="ราคาต่อครั้ง" action={<Badge tone={price.source === "admin" ? "blue" : price.source === "own" ? "green" : "neutral"}>{price.source === "admin" ? "ราคาพิเศษจากแอดมิน" : price.source === "own" ? "ราคาที่คุณตั้ง" : `ราคากลางระดับ ${RANKS[standing.rank].label}`}</Badge>} />
        <div className="flex flex-col gap-2 p-4 text-[15px]">
          <p className="num">ต่อครั้ง <span className="text-lg font-semibold">{formatTHB(price.rate)}</span> · ทดลองครั้งแรก <span className="font-semibold">{formatTHB(price.trial)}</span> · {cfg.session.packs.filter((p) => p.sessions > 1 && p.sessions <= cfg.session.maxPack[standing.rank]).map((p) => `แพ็ก ${p.sessions} ครั้งลด ${p.off}%`).join(" · ")}</p>
          <p className="text-sm text-muted">ค่าธรรมเนียมเทรนที่ยิมของระดับคุณ {standing.feePct}% · ถอนได้หลังลูกค้าจ่าย {standing.holdDays} วัน · ค่าเข้ายิม (ถ้ายิมเก็บ) บวกเพิ่มให้ลูกค้าจ่ายแยก และเป็นของยิม</p>
          {!mayOwn && price.source !== "admin" && <p className="text-sm text-muted">ตั้งราคาเองได้ตั้งแต่ระดับ {cfg.session.ownFrom === "none" ? "-" : RANKS[cfg.session.ownFrom].label} ขึ้นไป ราคากลางช่วยให้ราคาตลาดนิ่ง หรือขอปรับราคาพร้อมหลักฐานให้แอดมินอนุมัติ</p>}
          {waitingAsk && <p className="text-sm">รอแอดมินอนุมัติราคาใหม่ <b className="num">{formatTHB(waitingAsk.changes.rate)}/ครั้ง</b></p>}
          {/* every price lives at ปรับราคา (README 6.32) */}
          <Link href="/trainer/prices#onsite" className="inline-flex items-center gap-2 self-start rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-sm font-semibold hover:bg-surface-2">
            <Icon3D name="price" size={28} /> {mayOwn && price.source !== "admin" ? "ตั้งราคาที่ ปรับราคา" : "ปรับราคา"}
          </Link>
        </div>
      </Panel>

      {page && <CoachBasicsForm userId={me.id} back="/trainer/onsite/setup" v={{ coverUrl: card?.coverUrl ?? null, headline: page.headline ?? "", about: page.about ?? "", years: page.experience_years, specialties: page.specialties }} />}

      <Panel>
        <PanelHeader title="การแสดงผล (ลูกค้าเห็นตอนซื้อแพ็ก)" />
        <form action={saveOnsiteProfile} className="flex flex-col gap-3 p-4">
          {/* the words come from โปรไฟล์ของฉัน (one page for online and the gym; changes wait for the admin) */}
          <div className="flex flex-col gap-1.5 rounded-md bg-surface-2 px-3 py-2.5 text-[15px]">
            <p className="font-medium">{p?.headline || "ยังไม่มีข้อความแนะนำตัว"}</p>
            {p?.about && <p className="line-clamp-3 text-sm text-muted whitespace-pre-line">{p.about}</p>}
            {p?.specialties.length ? <p className="text-sm text-muted">{p.specialties.join(", ")}</p> : null}
            <Link href="/trainer/profile" className="text-sm font-medium text-brand-ink">ชื่อและรูปหน้า แก้ที่โปรไฟล์ของฉัน (รอแอดมินอนุมัติ)</Link>
          </div>
          <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="listed" defaultChecked={p?.listed ?? false} className="size-4" /> แสดงในหน้าหาเทรนเนอร์ (เปิดใช้เมื่อฟิตเป้าเปิดหน้าหาเทรนเนอร์)</label>
          <div><SubmitButton size="sm">บันทึก</SubmitButton></div>
        </form>
      </Panel>

      <Panel id="prep">
        <PanelHeader title="ของที่ลูกค้าต้องเตรียม (ทุกนัด)" action={p?.prep?.length ? <Badge tone="green">ใช้รายการของคุณ</Badge> : <Badge tone="neutral">ใช้รายการของแอป</Badge>} />
        <form action={savePrepDefaults} className="flex flex-col gap-3 px-4 pb-4">
          <p className="text-sm text-muted">ลูกค้าเห็นในการ์ดนัดถัดไปและติ๊กได้ คุณเห็นว่าเตรียมครบกี่อย่าง · ฝากของเฉพาะนัดได้ที่การ์ดนัดในหน้าเทรนที่ยิม</p>
          <label className="flex flex-col gap-1 text-sm font-medium">
            บรรทัดละอย่าง (ไม่เกิน {PREP_BASE_MAX} อย่าง)
            <Textarea name="prep" rows={5} maxLength={800} defaultValue={(p?.prep ?? []).join("\n")} placeholder={"เช่น ชุดออกกำลังกาย\nขวดน้ำ\nสมุดจดโปรแกรม"} />
            <span className="text-xs font-normal text-muted">เว้นว่าง = ใช้รายการของแอป ({DEFAULT_PREP.join(" · ")})</span>
          </label>
          <div><SubmitButton size="sm">บันทึก</SubmitButton></div>
        </form>
      </Panel>

      <Panel>
        <PanelHeader title="เทรนนอกยิม (บ้าน คอนโด ออฟฟิศของลูกค้า)" action={p?.mobile_on ? <Badge tone="green">เปิดรับ</Badge> : <Badge>ปิดอยู่</Badge>} />
        <form action={saveMobileService} className="flex flex-col gap-3 p-4">
          <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="mobile_on" defaultChecked={p?.mobile_on ?? false} className="size-4" /> รับเทรนที่สถานที่ของลูกค้า</label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Label hint="กดค้างบน Google Maps แล้วคัดลอกพิกัด เช่น 13.7563, 100.5018 (ไม่แสดงให้ลูกค้าเห็น)">จุดตั้งต้น<Input name="base" defaultValue={p?.mobile_lat != null ? `${p.mobile_lat}, ${p.mobile_lng}` : ""} maxLength={500} /></Label>
            <Label hint="ลูกค้าเห็น เช่น อารีย์ สะพานควาย">ย่านที่รับ<Input name="area" defaultValue={p?.mobile_area ?? ""} maxLength={120} /></Label>
            <Label>รัศมี (กม.)<Input name="radius" type="number" min={1} max={30} defaultValue={p?.mobile_radius_km ?? 5} className="num" /></Label>
            <Label hint={`0–${formatTHB(cfg.session.travelMax)} ต่อครั้ง ลูกค้าจ่ายเพิ่ม เป็นของคุณทั้งหมด ไม่หักค่าธรรมเนียม`}>ค่าเดินทางต่อครั้ง (บาท)<Input name="fee" type="number" min={0} max={cfg.session.travelMax / 100} defaultValue={p?.mobile_fee_satang != null ? p.mobile_fee_satang / 100 : 200} className="num" /></Label>
          </div>
          <div><SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton></div>
        </form>
        {p?.mobile_on && (
          <div className="border-t border-line">
            <p className="px-4 pt-3 text-sm font-medium">เวลารับเทรนนอกยิม</p>
            <HoursForm gymId="mobile" slots={slots.filter((s) => s.gym_id === null)} />
            {slots.some((s) => s.gym_id === null) && <form action={removeGymHours} className="px-4 pb-4"><input type="hidden" name="gym_id" value="mobile" /><ConfirmButton message="ลบเวลารับเทรนนอกยิมทั้งหมด?" className="text-sm font-medium text-red">ลบเวลานอกยิม</ConfirmButton></form>}
          </div>
        )}
      </Panel>

      <section id="gyms" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">ยิมที่สอนและเวลา</h2>
        {mine.map((g) => {
          const a = accessOn(g, orders, today, staff);
          return (
            <Panel key={g.id}>
              <PanelHeader title={g.name} action={
                <form action={removeGymHours}><input type="hidden" name="gym_id" value={g.id} /><ConfirmButton message={`เอา ${g.name} ออก?`} className="text-sm font-medium text-red">เอาออก</ConfirmButton></form>
              } />
              {g.partner && (
                <p className={`border-b border-line px-4 py-2 text-sm ${a.ok && !a.fee ? "text-muted" : "bg-yellow-soft"}`}>
                  {a.staff ? "คุณเป็นเทรนเนอร์ประจำยิมนี้ ไม่เสียค่าเข้า" : <>ยิมพาร์ทเนอร์ {POLICY[g.trainer_policy].short} {POLICY[g.trainer_policy].label}</>}
                  {g.venue_fee_satang ? ` · ลูกค้าที่ยังไม่เป็นสมาชิกจ่ายบัตร 1 วัน ${formatTHB(g.venue_fee_satang)}/ครั้ง รวมในราคา` : ""}
                  {!a.ok ? " · ยิมนี้ไม่รับเทรนเนอร์ข้างนอกแล้ว"
                    : a.until ? ` · บัตรของคุณใช้ได้ถึง ${formatThaiDate(a.until, "short")}`
                    : a.fee ? <> · คุณยังไม่เป็นสมาชิก ระบบหักบัตร 1 วัน {formatTHB(a.fee)} จากรายได้ทุกครั้งที่สอนที่นี่ · <Link href={`/trainer/gyms/${g.id}`} className="font-medium text-brand-ink underline">สมัคร{g.trainer_policy === "pass" ? "บัตรเทรนเนอร์" : "สมาชิก"}</Link> ถ้าสอนบ่อยจะคุ้มกว่า</>
                    : ""}
                </p>
              )}
              <HoursForm gymId={g.id} slots={slots.filter((s) => s.gym_id === g.id)} />
            </Panel>
          );
        })}
        <Panel>
          <details open={mine.length === 0}>
            <summary className="cursor-pointer px-4 py-3 font-semibold">+ เพิ่มยิมที่สอน</summary>
            <div className="border-t border-line">
              {pickable.length ? <HoursForm slots={[]} gyms={pickable} /> : <p className="p-4 text-sm text-muted">ไม่มียิมให้เลือกเพิ่ม</p>}
              <p className="px-4 pb-4 text-xs text-muted">ไม่เจอยิมของคุณ? ส่งชื่อยิมและลิงก์ Google Maps ให้ผู้ดูแลฟิตเป้า แล้วผู้ดูแลจะเพิ่มให้</p>
            </div>
          </details>
        </Panel>
      </section>
    </div>
  );
}
