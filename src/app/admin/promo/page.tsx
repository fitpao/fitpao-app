import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getSwitches } from "@/lib/switches";
import { formatDateTime, formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { AD_STATUS, adHeld, GOAL_LABEL, ITEM_LABEL, ITEMS, voucherTitle, type CampaignRow, type VoucherRow } from "@/lib/promo";
import { adStats, AD_COLS, openCampaigns, partnerBills, partners, promoUrl, today } from "@/lib/promo-data";
import { adminDecideAdGraphic, adminReviewAd, adminSaveCampaign, adminSavePartner, adminSaveVoucher, adminToggleCampaign, adminTogglePartner, adminToggleVoucher } from "@/actions/admin-promo";
import { AdEditForm, AdStateForms } from "@/components/promo/admin-ad-tools";
import { AdminNotice } from "@/components/admin/notice";
import { AdCard, CampaignBanner, PartnerMark, PromoGraphic, VoucherLine } from "@/components/promo/cards";
import { UploadForm } from "@/components/promo/upload-form";
import { GraphicField } from "@/components/promo/graphic-field";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ดีลและโฆษณา" };
const TABS = [{ key: "", label: "แคมเปญ" }, { key: "codes", label: "พาร์ทเนอร์และโค้ด" }, { key: "ads", label: "โฆษณา" }];
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
const check = "flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:text-white";

export default async function AdminPromoPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tab?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as string) : "";
  const t = today();
  const [sw, ps] = await Promise.all([getSwitches(), partners(true)]);
  const pName = (id: string | null) => ps.find((p) => p.id === id)?.name ?? "";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ดีลและโฆษณา" description="แคมเปญลดราคาที่ยิมและเทรนเนอร์เข้าร่วม โค้ดส่วนลดจากพาร์ทเนอร์ และโฆษณาที่ต้องตรวจก่อนขึ้น" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {!sw.ads && <p className="rounded-[14px] bg-yellow-soft px-4 py-2.5 text-[15px]">สวิตช์ “ดีล แคมเปญ และโฆษณา” ปิดอยู่ ลูกค้ายังไม่เห็นสิ่งที่ตั้งไว้ที่นี่ เปิดได้ที่ <Link href="/admin/settings" className="font-medium text-brand-ink underline">สวิตช์ฟีเจอร์</Link></p>}
      <nav aria-label="ดีลและโฆษณา" className="flex gap-1 overflow-x-auto rounded-[16px] bg-surface-2 p-1">
        {TABS.map((x) => <Link key={x.key} href={x.key ? `/admin/promo?tab=${x.key}` : "/admin/promo"} aria-current={tab === x.key ? "page" : undefined} className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${tab === x.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{x.label}</Link>)}
      </nav>
      {tab === "" && <Campaigns t={t} ps={ps} pName={pName} db={db} />}
      {tab === "codes" && <Codes t={t} ps={ps} db={db} />}
      {tab === "ads" && <Ads db={db} />}
    </div>
  );
}

type Db = Awaited<ReturnType<typeof requireAdmin>>["db"];
type Ps = Awaited<ReturnType<typeof partners>>;

async function Campaigns({ t, ps, pName, db }: { t: string; ps: Ps; pName: (id: string | null) => string; db: Db }) {
  const camps = await openCampaigns({ all: true });
  const { data: joins } = camps.length ? await db.from("campaign_joins").select("campaign_id, pct, gym:gyms(name), trainer:profiles!campaign_joins_trainer_id_fkey(full_name)").in("campaign_id", camps.map((c) => c.id)) : { data: [] };
  // what festivals have cost the platform (subsidies on sales so far)
  const ids = camps.filter((c) => c.festival).map((c) => c.id);
  const [{ data: go }, { data: gp }] = ids.length ? await Promise.all([
    db.from("gym_orders").select("campaign_id, subsidy_satang").in("campaign_id", ids).eq("status", "paid"),
    db.from("session_packs").select("campaign_id, subsidy_satang").in("campaign_id", ids).eq("status", "paid"),
  ]) : [{ data: [] }, { data: [] }];
  const cost = (id: string) => [...(go ?? []), ...(gp ?? [])].filter((r) => r.campaign_id === id).reduce((a, r) => a + (r.subsidy_satang as number), 0);
  const sorted = [...camps].sort((a, b) => b.ends_on.localeCompare(a.ends_on)).slice(0, 30);
  return (
    <>
      <section className="flex flex-col gap-3">
        {sorted.length === 0 ? <p className="text-[15px] text-muted">ยังไม่มีแคมเปญ</p> : sorted.map((c: CampaignRow) => {
          const js = (joins ?? []).filter((j) => j.campaign_id === c.id);
          return (
            <Panel key={c.id} className="flex flex-col gap-3 p-3">
              <CampaignBanner c={c} today={t} joined={js.length} partner={pName(c.partner_id) || null} banner={promoUrl(c.banner_path)} />
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
                <span className="text-muted">{formatThaiDate(c.starts_on, "short")}–{formatThaiDate(c.ends_on, "short")} · {c.covers.map((x) => ITEM_LABEL[x]).join(", ")}{c.festival ? ` · ฟิตเป้าจ่ายไปแล้ว ${formatTHB(cost(c.id))}` : ""}{!c.active ? " · หยุดแล้ว" : ""}</span>
                <form action={adminToggleCampaign}><input type="hidden" name="campaign_id" value={c.id} /><SubmitButton size="sm" variant="secondary">{c.active ? "หยุดแคมเปญ" : "เปิดอีกครั้ง"}</SubmitButton></form>
              </div>
              <GraphicField kind="campaign" id={c.id} has={!!c.banner_path} />
              {js.length > 0 && <p className="px-1 text-sm">ร่วม: {js.map((j) => `${one(j.gym as unknown as { name: string } | null)?.name ?? one(j.trainer as unknown as { full_name: string } | null)?.full_name} ${j.pct}%`).join(" · ")}</p>}
            </Panel>
          );
        })}
      </section>
      <Panel>
        <PanelHeader title="สร้างแคมเปญ" />
        <UploadForm action={adminSaveCampaign} folder="campaigns" label="รูปกราฟิกแคมเปญ (ไม่ใส่ก็ได้)" hint="สัดส่วน 9:4 (1200×533 px) เท่าการ์ดแคมเปญเดิม ไม่เกิน 2 MB ใส่ข้อความในรูปได้ · ไม่ใส่จะใช้การ์ดสีไล่ระดับพร้อมชื่อแคมเปญ" submit="สร้างแคมเปญ" className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Label>ชื่อแคมเปญ<Input name="title" required maxLength={60} placeholder="เช่น ฟิตทั้งเมือง" /></Label>
            <Label>คำโปรย<Input name="subtitle" maxLength={140} placeholder="เช่น ยิมและเทรนเนอร์ลดพร้อมกัน 10–30%" /></Label>
            <Label>เริ่ม<Input name="starts_on" type="date" required defaultValue={t} /></Label>
            <Label>จบ (ไม่เกิน 90 วัน)<Input name="ends_on" type="date" required /></Label>
            <Label>ส่วนลดต่ำสุด %<Input name="min_pct" type="number" min={5} max={70} defaultValue={10} required className="num" /></Label>
            <Label>ส่วนลดสูงสุด %<Input name="max_pct" type="number" min={5} max={70} defaultValue={30} required className="num" /></Label>
            <Label>ร่วมกับพาร์ทเนอร์<Select name="partner_id" defaultValue=""><option value="">ไม่มี</option>{ps.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Label>
            <div className="grid grid-cols-2 gap-3"><Label>สี 1<Input name="tone1" type="color" defaultValue="#7047eb" /></Label><Label>สี 2<Input name="tone2" type="color" defaultValue="#321574" /></Label></div>
          </div>
          <fieldset className="flex flex-col gap-1.5"><legend className="text-sm font-medium">ลดอะไร</legend><div className="flex flex-wrap gap-2">{ITEMS.map((i) => <label key={i} className={check}><input type="checkbox" name="covers" value={i} defaultChecked={i !== "pt"} className="sr-only" />{ITEM_LABEL[i]}</label>)}</div></fieldset>
          <div className="flex flex-wrap items-end gap-3 rounded-md border border-line p-3">
            <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="festival" className="size-4" /> เทศกาลใหญ่: ฟิตเป้าร่วมออกส่วนลด</label>
            <Label hint="ไม่เกินส่วนลดต่ำสุด สูงสุด 30">ฟิตเป้าออก %<Input name="platform_pct" type="number" min={1} max={30} defaultValue={5} className="num w-28" /></Label>
          </div>
          <p className="text-xs text-muted">ลูกค้าจ่ายราคาที่ลดแล้ว ยิม/เทรนเนอร์ออกส่วนลดเอง ยกเว้นเทศกาลที่ฟิตเป้าจ่ายส่วนของตัวเองเพิ่มให้ผู้ขาย (นับในกระเป๋าเงินของผู้ขาย) ค่าธรรมเนียมคิดจากยอดที่ผู้ขายได้</p>
        </UploadForm>
      </Panel>
    </>
  );
}

async function Codes({ t, ps, db }: { t: string; ps: Ps; db: Db }) {
  const [{ data: vs }, bills] = await Promise.all([db.from("vouchers").select("id, partner_id, kind, value, max_off, min_spend, use_at, applies_to, detail, quota, starts_on, ends_on, active, code").order("created_at", { ascending: false }).limit(60), partnerBills()]);
  const ids = (vs ?? []).map((v) => v.id as string);
  const { data: claims } = ids.length ? await db.from("voucher_claims").select("voucher_id, used_at").in("voucher_id", ids).limit(100000) : { data: [] };
  return (
    <>
      <Panel>
        <PanelHeader title={`พาร์ทเนอร์ (${ps.length})`} />
        <ul className="divide-y divide-line">
          {ps.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-[15px]">
              <PartnerMark name={p.name} color={p.color} logo={promoUrl(p.logo_path)} size={36} />
              <span className="min-w-0 flex-1">{p.name} <span className="text-sm text-muted">· {{ brand: "แบรนด์", bank: "ธนาคาร/บัตร", clinic: "คลินิก", other: "อื่นๆ" }[p.kind]}{!p.active ? " · ปิดอยู่" : ""}</span>
                {(bills.get(p.id) ?? []).length > 0 && <span className="block text-xs text-muted">เรียกเก็บ (โค้ดในแอปที่ใช้แล้ว): {(bills.get(p.id) ?? []).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 3).map((b) => `${b.month} ${b.uses} ครั้ง ${formatTHB(b.total)}`).join(" · ")}</span>}
              </span>
              <form action={adminTogglePartner}><input type="hidden" name="partner_id" value={p.id} /><SubmitButton size="sm" variant="secondary">{p.active ? "ปิด" : "เปิด"}</SubmitButton></form>
              {p.kind === "brand" && (
                <div className="w-full">
                  {p.sponsor_path && <PromoGraphic src={promoUrl(p.sponsor_path)!} kind="sponsor" sponsored chips={["โฆษณา · สปอนเซอร์"]} label={`สปอนเซอร์ ${p.name}`} className="mb-2 max-w-sm" />}
                  <GraphicField kind="sponsor" id={p.id} has={!!p.sponsor_path} />
                  <p className="mt-1 text-xs text-muted">การ์ดสปอนเซอร์ขึ้นหน้าแรกลูกค้าเมื่อแบรนด์นี้มีโค้ดที่ใช้ได้อยู่ · ไม่มีรูป = ใช้ภาพขวดน้ำของฟิตเป้า</p>
                </div>
              )}
            </li>
          ))}
        </ul>
        <UploadForm action={adminSavePartner} folder="partners" label="โลโก้ (ไม่ใส่ก็ได้)" hint="สี่เหลี่ยมจัตุรัส ไม่เกิน 2 MB ใช้เมื่อได้รับอนุญาตจากพาร์ทเนอร์แล้วเท่านั้น" submit="เพิ่มพาร์ทเนอร์" className="flex flex-col gap-3 border-t border-line p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Label>ชื่อ<Input name="name" required maxLength={60} /></Label>
            <Label>ประเภท<Select name="kind"><option value="brand">แบรนด์</option><option value="bank">ธนาคาร/บัตร</option><option value="clinic">คลินิก</option><option value="other">อื่นๆ</option></Select></Label>
            <Label>สี<Input name="color" type="color" defaultValue="#321574" /></Label>
          </div>
        </UploadForm>
      </Panel>
      <Panel>
        <PanelHeader title="โค้ดส่วนลด" />
        {(vs ?? []).length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีโค้ด</p> : (
          <ul className="divide-y divide-line">
            {((vs ?? []) as (VoucherRow & { code: string | null })[]).map((v) => {
              const p = ps.find((x) => x.id === v.partner_id);
              const c = (claims ?? []).filter((x) => x.voucher_id === v.id);
              return (
                <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  {p && <VoucherLine v={v} partner={{ name: p.name, color: p.color, logo: promoUrl(p.logo_path) }} />}
                  <span className="num text-sm text-muted">เก็บ {c.length}/{v.quota}{v.use_at === "app" ? ` · ใช้ ${c.filter((x) => x.used_at).length}` : ` · โค้ด ${v.code}`}{!v.active || v.ends_on < t ? " · ปิด/หมดเวลา" : ""}</span>
                  <form action={adminToggleVoucher}><input type="hidden" name="voucher_id" value={v.id} /><SubmitButton size="sm" variant="secondary">{v.active ? "ปิด" : "เปิด"}</SubmitButton></form>
                </li>
              );
            })}
          </ul>
        )}
        {ps.some((p) => p.active) && (
          <form action={adminSaveVoucher} className="flex flex-col gap-3 border-t border-line p-4">
            <p className="font-medium">สร้างโค้ด</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label>พาร์ทเนอร์<Select name="partner_id">{ps.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Label>
              <Label>ชนิด<Select name="kind"><option value="pct">ลดเป็น %</option><option value="amount">ลดเป็นบาท</option></Select></Label>
              <Label hint="% หรือ บาท ตามชนิด">มูลค่า<Input name="value" type="number" min={1} step="any" required className="num" /></Label>
              <Label hint="เฉพาะลดเป็น %">ลดสูงสุด (บาท)<Input name="max_off" type="number" min={1} className="num" /></Label>
              <Label>ซื้อขั้นต่ำ (บาท)<Input name="min_spend" type="number" min={0} defaultValue={0} className="num" /></Label>
              <Label>จำนวนโค้ด<Input name="quota" type="number" min={1} defaultValue={100} required className="num" /></Label>
              <Label>ใช้ที่<Select name="use_at"><option value="app">ในแอป (พาร์ทเนอร์จ่ายส่วนลด)</option><option value="partner">ที่ร้านพาร์ทเนอร์</option></Select></Label>
              <Label hint="ที่ร้าน: ตัวอักษรอังกฤษพิมพ์ใหญ่/ตัวเลข">โค้ดที่ร้าน<Input name="code" maxLength={20} placeholder="FITPAO20" className="uppercase" /></Label>
              <Label>รายละเอียด<Input name="detail" required maxLength={140} placeholder="เช่น บัตรเข้ายิมรายวันในแอป" /></Label>
              <Label>เริ่ม<Input name="starts_on" type="date" required defaultValue={t} /></Label>
              <Label>หมดเขต<Input name="ends_on" type="date" required /></Label>
            </div>
            <fieldset className="flex flex-col gap-1.5"><legend className="text-sm font-medium">โค้ดในแอปใช้กับ</legend><div className="flex flex-wrap gap-2">{ITEMS.map((i) => <label key={i} className={check}><input type="checkbox" name="applies_to" value={i} className="sr-only" />{ITEM_LABEL[i]}</label>)}</div></fieldset>
            <p className="text-xs text-muted">โค้ดในแอป: ผู้ขายได้ราคาเต็ม ฟิตเป้าเรียกเก็บส่วนลดจากพาร์ทเนอร์ตามยอดใช้จริงด้านบน · ลูกค้าเก็บได้คนละ 1 โค้ด ใช้ได้ครั้งเดียว</p>
            <div><SubmitButton>สร้างโค้ด</SubmitButton></div>
          </form>
        )}
      </Panel>
    </>
  );
}

async function Ads({ db }: { db: Db }) {
  const { data } = await db.from("ads").select(`${AD_COLS}, gym:gyms(name), trainer:profiles!ads_trainer_id_fkey(full_name)`).order("created_at", { ascending: false }).limit(80);
  const rows = (data ?? []) as unknown as (Record<string, unknown> & { id: string; image_path: string | null; image_pending: string | null; image_sent_at: string | null; status: string; held: boolean | null; hold_note: string | null; headline: string; body: string | null; cta: string; tone: "navy"; placement: string; daily_satang: number; days: number; amount_satang: number; flags: string[]; note: string | null; note_at: string | null; edited_at: string | null; goals: string[]; gym_id: string | null; created_at: string; paid_at: string | null; starts_on: string | null; ends_on: string | null; gym: unknown; trainer: unknown })[];
  const stats = await adStats(rows.map((r) => r.id));
  const owner = (r: (typeof rows)[number]) => one(r.gym as { name: string } | null)?.name ?? one(r.trainer as { full_name: string } | null)?.full_name ?? "";
  const review = rows.filter((r) => r.status === "review");
  // owners' own graphics waiting (README 6.55): shown here through short-lived links to their private staging files
  const waiting = rows.filter((r) => r.image_pending);
  const signed = waiting.length ? (await db.storage.from("pic-staging").createSignedUrls(waiting.map((r) => r.image_pending!), 3600)).data ?? [] : [];
  const urlOf = (p: string) => signed.find((x) => x.path === p)?.signedUrl ?? null;
  const income = rows.filter((r) => r.paid_at).reduce((a, r) => a + r.amount_satang, 0);
  const audience = (r: (typeof rows)[number]) => `${r.placement === "home" ? "หน้าแรก · แบนเนอร์" : "ในรายการหาเทรนเนอร์/ยิม"} · ${r.goals.length ? `เฉพาะเป้าหมาย ${r.goals.map((g) => GOAL_LABEL[g] ?? g).join(", ")}` : "ลูกค้าทุกคน"}`;
  const noteLine = (r: (typeof rows)[number]) => (r.note || (adHeld(r) && r.hold_note)) && (
    <p className={`rounded-md px-3 py-1.5 text-sm ${adHeld(r) || r.status === "rejected" || r.status === "canceled" ? "bg-red-soft" : "bg-surface-2"}`}>
      {adHeld(r) && r.hold_note && <span className="block"><b>หยุดไว้เพราะ:</b> {r.hold_note}</span>}
      {r.note && !(adHeld(r) && r.note === r.hold_note) && <span className="block"><b>ข้อความถึงเจ้าของ{r.note_at ? ` (${formatDateTime(r.note_at)})` : ""}:</b> {r.note}</span>}
    </p>
  );
  return (
    <>
      {waiting.length > 0 && (
        <Panel>
          <PanelHeader title={`รูปโฆษณารออนุมัติ (${waiting.length})`} />
          <p className="border-b border-line px-4 py-2 text-sm text-muted">ตรวจที่ขนาดจริงในหน้าแรก: โทนกรม/ส้มตาม CI ตัวหนังสืออ่านง่าย ไม่อ้างผลลดน้ำหนักเป็นตัวเลข ไม่มีช่องทางติดต่อนอกแอป ไม่ใช้รูปคนจริงที่ไม่ได้รับอนุญาต</p>
          <ul className="divide-y divide-line">
            {waiting.map((r) => {
              const url = urlOf(r.image_pending!);
              return (
                <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                  <p className="text-sm"><b>{owner(r)}</b> · {r.headline}{r.image_sent_at ? ` · ส่งเมื่อ ${formatDateTime(r.image_sent_at)}` : ""}</p>
                  {url ? <AdCard headline={r.headline} body={r.body} cta={r.cta} tone={r.tone} owner={owner(r)} image={url} /> : <p className="text-sm text-red">เปิดรูปไม่ได้ (ไฟล์อาจถูกลบ) ไม่อนุมัติแล้วให้ส่งใหม่</p>}
                  {r.image_path && <p className="text-xs text-muted">ตอนนี้แสดงรูปที่อนุมัติไว้ก่อนหน้า อนุมัติแล้วจะเปลี่ยนเป็นรูปนี้</p>}
                  <div className="flex flex-wrap gap-2">
                    {url && <form action={adminDecideAdGraphic}><input type="hidden" name="ad_id" value={r.id} /><input type="hidden" name="outcome" value="approve" /><SubmitButton size="sm">อนุมัติรูป</SubmitButton></form>}
                    <form action={adminDecideAdGraphic} className="flex min-w-0 flex-1 flex-wrap gap-2"><input type="hidden" name="ad_id" value={r.id} /><input type="hidden" name="outcome" value="reject" /><Input name="note" required minLength={2} maxLength={300} placeholder="เหตุผล เช่น สีไม่ตรงโทนแอป (เจ้าของเห็น)" aria-label="เหตุผลที่ไม่อนุมัติรูป" className="min-w-0 flex-1" /><SubmitButton size="sm" variant="secondary">ไม่อนุมัติรูป</SubmitButton></form>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      <Panel>
        <PanelHeader title={`รอตรวจ (${review.length})`} />
        <p className="border-b border-line px-4 py-2 text-sm text-muted">ตรวจก่อนเจ้าของชำระเงิน: ไม่อ้างผลลดน้ำหนักเป็นตัวเลข ไม่รับประกันผลลัพธ์ ไม่อ้างผลทางการแพทย์ ไม่มีช่องทางติดต่อนอกแอป ไม่ผ่านไม่เสียเงิน</p>
        {review.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีโฆษณารอตรวจ</p> : (
          <ul className="divide-y divide-line">
            {review.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                <AdCard headline={r.headline} body={r.body} cta={r.cta} tone={r.tone} owner={owner(r)} compact image={promoUrl(r.image_path)} />
                <GraphicField kind="ad" id={r.id} has={!!r.image_path} />
                <p className="text-sm text-muted">{owner(r)} · {audience(r)} · {formatTHB(r.daily_satang)}/วัน × {r.days} วัน · ส่งเมื่อ {formatDateTime(r.created_at)}</p>
                {r.flags.length > 0 && <p className="flex flex-wrap gap-1.5">{r.flags.map((f) => <Badge key={f} tone="red">{f}</Badge>)}</p>}
                <div className="flex flex-wrap gap-2">
                  <form action={adminReviewAd}><input type="hidden" name="ad_id" value={r.id} /><input type="hidden" name="outcome" value="approve" /><SubmitButton size="sm">อนุมัติ</SubmitButton></form>
                  <form action={adminReviewAd} className="flex min-w-0 flex-1 flex-wrap gap-2"><input type="hidden" name="ad_id" value={r.id} /><input type="hidden" name="outcome" value="reject" /><Input name="note" required minLength={2} maxLength={300} placeholder="เหตุผลที่ไม่อนุมัติ / ต้องแก้อะไร (เจ้าของเห็น)" className="h-9 min-w-0 flex-1 basis-60" aria-label="เหตุผลที่ไม่อนุมัติ" /><SubmitButton size="sm" variant="secondary">ไม่อนุมัติ</SubmitButton></form>
                </div>
                {noteLine(r)}
                <AdEditForm r={r} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel>
        <PanelHeader title="โฆษณาทั้งหมด" action={<span className="num text-sm text-muted">รายได้โฆษณา {formatTHB(income)}</span>} />
        <ul className="divide-y divide-line">
          {rows.filter((r) => r.status !== "review").map((r) => {
            const s = stats.get(r.id) ?? { views: 0, clicks: 0 };
            return (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3 text-[15px]">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-medium">{r.headline}{adHeld(r) ? <Badge tone="red">{AD_STATUS.held.label}</Badge> : <Badge tone={AD_STATUS[r.status]?.tone ?? "neutral"}>{AD_STATUS[r.status]?.label}</Badge>}{r.edited_at && <Badge>แก้โดยทีมงาน</Badge>}</span>
                  <span className="block text-sm text-muted">{owner(r)} · {audience(r)} · {formatTHB(r.amount_satang)}{r.starts_on ? ` · ${formatThaiDate(r.starts_on, "short")}–${formatThaiDate(r.ends_on!, "short")}` : ""}{r.paid_at ? ` · เห็น ${s.views} กด ${s.clicks}` : ""}</span>
                </span>
                {r.image_path && <AdCard headline={r.headline} body={r.body} cta={r.cta} tone={r.tone} owner={owner(r)} compact image={promoUrl(r.image_path)} />}
                <GraphicField kind="ad" id={r.id} has={!!r.image_path} />
                {noteLine(r)}
                <AdStateForms r={r} />
                <AdEditForm r={r} />
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">หยุดชั่วคราว: เจ้าของเห็นเหตุผลและเปิดเองไม่ได้ วันโฆษณายังนับตามกำหนด · ยกเลิกถาวร/หยุดไม่คืนเงินอัตโนมัติ ถ้าต้องคืนให้บันทึกแยก · ทุกข้อความและการแก้ไขอยู่ในบันทึกการใช้งาน · ใบกำกับภาษีค่าโฆษณาออกแยกโดยฝ่ายบัญชี</p>
      </Panel>
    </>
  );
}
