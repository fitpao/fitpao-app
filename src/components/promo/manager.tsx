import { CampaignBanner } from "@/components/promo/cards";
import { AdForm } from "@/components/promo/ad-form";
import { AD_STATUS, adHeld, GOAL_LABEL, platformShare } from "@/lib/promo";
import { formatDateTime, formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { adsOf, eligible, joinsOf, openCampaigns, partners, promoUrl, today } from "@/lib/promo-data";
import { cancelAd, joinCampaign, leaveCampaign, pauseAd, payAd, sendAdGraphic } from "@/actions/promo";
import { ImageField } from "@/components/coach/image-field";
import { GRAPHIC_SIZE } from "@/lib/promo";
import { AdCard } from "@/components/promo/cards";
import { Input } from "@/components/ui/field";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

/** the seller's side of marketing: join campaigns with a discount, buy ads (shared by partner gyms and trainers) */
export async function PromoManager({ as, userId, ownerId, ownerName }: { as: "gym" | "trainer"; /** who is signed in (their picture uploads go to their own folder) */ userId: string; ownerId: string; ownerName: string }) {
  const owner = as === "gym" ? { gym: ownerId } : { trainer: ownerId };
  const t = today();
  const [why, camps, joins, ads, ps] = await Promise.all([eligible(owner), openCampaigns(), joinsOf(as === "gym" ? { gyms: [ownerId] } : { trainers: [ownerId] }), adsOf(owner), partners()]);
  const mine = joins.get(ownerId) ?? [];
  const relevant = camps.filter((c) => (as === "trainer" ? c.covers.includes("pack") : c.covers.some((x) => x !== "pack")));
  const sells = as === "gym" ? "บัตรรายวัน สมาชิก และ PT ของยิม" : "แพ็กเทรน";
  return (
    <div className="flex flex-col gap-5">
      {why && <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">{why} จึงยังเข้าร่วมแคมเปญหรือซื้อโฆษณาไม่ได้</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">แคมเปญลดราคา</h2>
        <p className="text-sm text-muted">ฟิตเป้าจัดช่วงลดราคาพร้อมกันทั้งแอป ลูกค้าเห็นในหมวดดีลพิเศษ เลือกส่วนลดเองในช่วงที่กำหนด ใช้กับ{sells}ที่ขายในแอปช่วงแคมเปญ ออกเมื่อไรราคากลับเป็นปกติ (รายการที่ขายไปแล้วไม่เปลี่ยน)</p>
        {relevant.length === 0 ? <EmptyState title="ยังไม่มีแคมเปญที่เปิดรับ" /> : relevant.map((c) => {
          const j = mine.find((x) => x.campaign.id === c.id);
          const ex = 100000, pct = j?.pct ?? c.min_pct, share = platformShare(c, pct);
          return (
            <Panel key={c.id} className="flex flex-col gap-3 p-3">
              <CampaignBanner c={c} today={t} partner={ps.find((p) => p.id === c.partner_id)?.name} banner={promoUrl(c.banner_path)} />
              <p className="px-1 text-sm text-muted">
                ตัวอย่าง: ราคา {formatTHB(ex)} ลด {pct}% ลูกค้าจ่าย {formatTHB(ex - ex * pct / 100)}{share ? ` ฟิตเป้าออกให้อีก ${formatTHB(ex * share / 100)} คุณได้ยอดก่อนหักค่าธรรมเนียม ${formatTHB(ex - ex * (pct - share) / 100)}` : ""}
              </p>
              {!why && (
                <div className="flex flex-wrap items-end gap-2 px-1">
                  <form action={joinCampaign} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="as" value={as} /><input type="hidden" name="campaign_id" value={c.id} />
                    <label className="flex flex-col gap-1 text-sm font-medium">ส่วนลด ({c.min_pct}–{c.max_pct}%)<Input name="pct" type="number" min={c.min_pct} max={c.max_pct} defaultValue={pct} required className="num w-28" /></label>
                    <SubmitButton size="sm">{j ? "เปลี่ยนส่วนลด" : "เข้าร่วม"}</SubmitButton>
                  </form>
                  {j && <form action={leaveCampaign}><input type="hidden" name="as" value={as} /><input type="hidden" name="campaign_id" value={c.id} /><SubmitButton size="sm" variant="secondary">ออกจากแคมเปญ</SubmitButton></form>}
                  {j && <Badge tone="green">เข้าร่วมแล้ว ลด {j.pct}%</Badge>}
                </div>
              )}
            </Panel>
          );
        })}
      </section>

      <Panel>
        <PanelHeader title="โฆษณา" />
        {ads.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีโฆษณา</p> : (
          <ul className="divide-y divide-line">
            {ads.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 px-4 py-3">
                <AdCard headline={a.headline} body={a.body} cta={a.cta} tone={a.tone} owner={ownerName} compact image={promoUrl(a.image_path)} />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {adHeld(a) ? <Badge tone="red">{AD_STATUS.held.label}</Badge> : <Badge tone={AD_STATUS[a.status]?.tone ?? "neutral"}>{a.status === "active" && !a.running ? "จบแล้ว" : AD_STATUS[a.status]?.label}</Badge>}
                  <span className="text-muted">{a.placement === "home" ? "หน้าแรก · แบนเนอร์" : "ในรายการหาเทรนเนอร์/ยิม"} · {formatTHB(a.daily_satang)}/วัน × {a.days} วัน = {formatTHB(a.amount_satang)}{a.starts_on ? ` · ${formatThaiDate(a.starts_on, "short")}–${formatThaiDate(a.ends_on!, "short")}` : ""}</span>
                  {a.paid_at && <span className="num text-muted">เห็น {a.stats.views.toLocaleString("th-TH")} · กด {a.stats.clicks.toLocaleString("th-TH")}{a.stats.views ? ` (${((a.stats.clicks / a.stats.views) * 100).toFixed(1)}%)` : ""}</span>}
                </div>
                <p className="text-xs text-muted">ใครเห็น: {a.goals.length ? `ลูกค้าที่ตั้งเป้าหมาย ${a.goals.map((g) => GOAL_LABEL[g] ?? g).join(", ")}` : "ลูกค้าทุกคน"} · แสดงสลับกับโฆษณาอื่น ยิ่งงบต่อวันสูงยิ่งเห็นบ่อย</p>
                {(a.note || (adHeld(a) && a.hold_note)) && (
                  <p className={`rounded-md px-3 py-2 text-sm ${adHeld(a) || a.status === "rejected" ? "bg-red-soft" : "bg-surface-2"}`}>
                    {adHeld(a) && a.hold_note && <span className="block"><b>หยุดไว้เพราะ:</b> {a.hold_note}</span>}
                    {a.note && !(adHeld(a) && a.note === a.hold_note) && <span className="block"><b>ข้อความจากทีมงาน{a.note_at ? ` (${formatDateTime(a.note_at)})` : ""}:</b> {a.note}</span>}
                    {adHeld(a) && <span className="block text-muted">ทีมงานจะเปิดให้แสดงต่อเมื่อเรื่องนี้เรียบร้อย ติดต่อทีมงานผ่านหน้าบัญชีได้ (วันโฆษณายังนับตามกำหนด)</span>}
                  </p>
                )}
                {a.edited_at && <p className="text-xs text-muted">ทีมงานแก้ไขข้อความหรือกลุ่มเป้าหมายเมื่อ {formatDateTime(a.edited_at)}</p>}
                {a.placement === "home" && !["rejected", "canceled"].includes(a.status) && (
                  // the owner's own graphic for the card (README 6.55): the admin approves it first, to keep one look across the app
                  <details className="rounded-[12px] border border-line px-3 py-2">
                    <summary className="cursor-pointer text-sm font-medium text-brand-ink">
                      {a.image_pending ? "รูปโฆษณา: รอแอดมินอนุมัติ" : a.image_path ? "รูปโฆษณา: แสดงอยู่ · เปลี่ยน/เอาออก" : "ใช้รูปกราฟิกของคุณแทนการ์ด"}
                    </summary>
                    {a.image_note && !a.image_pending && <p className="mt-2 rounded-md bg-red-soft px-3 py-2 text-sm"><b>รูปล่าสุดไม่ผ่าน:</b> {a.image_note}</p>}
                    <form action={sendAdGraphic} className="flex flex-col gap-3 pt-3">
                      <input type="hidden" name="as" value={as} />
                      <input type="hidden" name="ad_id" value={a.id} />
                      <ImageField userId={userId} name="graphic" label={a.image_pending ? "ส่งรูปใหม่แทนรูปที่รออยู่" : "รูปกราฟิก"} current={promoUrl(a.image_path)} maxSide={1200}
                        hint={`สัดส่วน ${GRAPHIC_SIZE.ad.ratio} (${GRAPHIC_SIZE.ad.px} px) เท่าการ์ดโฆษณาเดิม ใช้โทนกรม/ส้มของฟิตเป้า ตัวหนังสืออ่านง่าย ไม่อ้างผลลดน้ำหนักเป็นตัวเลข · แอปติดป้าย “โฆษณา” ให้เอง · แอดมินตรวจก่อนแสดง`} />
                      <div><SubmitButton size="sm" variant="secondary">ส่งให้แอดมินตรวจ</SubmitButton></div>
                    </form>
                  </details>
                )}
                <div className="flex flex-wrap gap-2">
                  {a.status === "approved" && <form action={payAd}><input type="hidden" name="as" value={as} /><input type="hidden" name="ad_id" value={a.id} /><SubmitButton size="sm">ชำระ {formatTHB(a.amount_satang)} เพื่อเริ่มแสดง</SubmitButton></form>}
                  {(a.status === "active" || a.status === "paused") && !adHeld(a) && a.running !== false && (a.ends_on ?? "") >= t && <form action={pauseAd}><input type="hidden" name="as" value={as} /><input type="hidden" name="ad_id" value={a.id} /><SubmitButton size="sm" variant="secondary">{a.status === "active" ? "หยุดชั่วคราว" : "แสดงต่อ"}</SubmitButton></form>}
                  {["review", "approved", "rejected"].includes(a.status) && <form action={cancelAd}><input type="hidden" name="as" value={as} /><input type="hidden" name="ad_id" value={a.id} /><SubmitButton size="sm" variant="secondary">ยกเลิก</SubmitButton></form>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {!why && (
          <details className="border-t border-line p-4">
            <summary className="cursor-pointer font-medium text-brand-ink">สร้างโฆษณาใหม่</summary>
            <div className="mt-3"><AdForm as={as} owner={ownerName} /></div>
          </details>
        )}
      </Panel>
    </div>
  );
}
