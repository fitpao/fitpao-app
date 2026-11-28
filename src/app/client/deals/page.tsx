import { notFound } from "next/navigation";
import { Copy } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { codesOnOffer, myCodes, openCampaigns, partners, promoUrl, today } from "@/lib/promo-data";
import { voucherLive, voucherTitle } from "@/lib/promo";
import { collectCode, setAdChoice } from "@/actions/promo";
import { CampaignBanner, PartnerMark, VoucherLine } from "@/components/promo/cards";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ดีลพิเศษ" };

/** campaigns the gyms and trainers joined, partners' codes to collect, and the codes this client has */
export default async function DealsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("client");
  if (!(await getSwitches()).ads) notFound();
  const sp = await searchParams;
  const t = today();
  const db = createAdminClient();
  const [camps, offer, mine, ps, { data: pref }] = await Promise.all([openCampaigns(), codesOnOffer(me.id), myCodes(me.id), partners(), db.from("ad_prefs").select("use_goal").eq("client_id", me.id).maybeSingle()]);
  const { data: joinRows } = camps.length ? await db.from("campaign_joins").select("campaign_id").in("campaign_id", camps.map((c) => c.id)) : { data: [] };
  const usable = mine.filter((c) => !c.used_at && voucherLive(c.voucher, t) && c.partner?.active);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ดีลพิเศษ" description="แคมเปญที่ยิมและเทรนเนอร์ลดพร้อมกัน และโค้ดส่วนลดจากพาร์ทเนอร์ของฟิตเป้า" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">แคมเปญ</h2>
        {camps.length === 0 ? <EmptyState title="ยังไม่มีแคมเปญตอนนี้" /> : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {camps.map((c) => (
              <div key={c.id} className="flex flex-col gap-1.5">
                <CampaignBanner c={c} today={t} joined={(joinRows ?? []).filter((j) => j.campaign_id === c.id).length} partner={ps.find((p) => p.id === c.partner_id)?.name} banner={promoUrl(c.banner_path)} />
                <p className="px-1 text-xs text-muted">ราคาลดแสดงในหน้ายิมและหน้าเทรนเนอร์ที่ร่วมรายการ ({[c.covers.includes("pack") && "แพ็กเทรน", c.covers.includes("day") && "บัตรรายวัน", c.covers.includes("member") && "สมาชิกยิม", c.covers.includes("pt") && "PT ของยิม"].filter(Boolean).join(" ")})</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <Panel>
        <PanelHeader title="โค้ดของฉัน" />
        {usable.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีโค้ดที่ใช้ได้ เก็บโค้ดด้านล่าง หรือทำภารกิจสปอนเซอร์</p> : (
          <ul className="divide-y divide-line">
            {usable.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <VoucherLine v={c.voucher} partner={{ name: c.partner!.name, color: c.partner!.color, logo: promoUrl(c.partner!.logo_path) }} />
                {c.voucher.use_at === "partner"
                  ? <span className="flex items-center gap-1.5 rounded-md border border-dashed border-line px-3 py-1.5 font-mono text-[15px] font-semibold tracking-wider"><Copy size={14} className="text-muted" aria-hidden />{c.voucher.code}</span>
                  : <Badge tone="green">{c.held_until && Date.parse(c.held_until) > Date.now() ? "กำลังใช้กับรายการที่รอชำระ" : "ใช้ให้อัตโนมัติตอนชำระ"}</Badge>}
                {c.source === "quest" && <Badge tone="blue">จากภารกิจ</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="โค้ดจากพาร์ทเนอร์" />
        {offer.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีโค้ดตอนนี้</p> : (
          <ul className="divide-y divide-line">
            {offer.map(({ v, partner, taken, mine: got }) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <VoucherLine v={v} partner={{ name: partner!.name, color: partner!.color, logo: promoUrl(partner!.logo_path) }} taken={taken} />
                {got ? <Badge tone={got.used_at ? "neutral" : "green"}>{got.used_at ? "ใช้แล้ว" : "เก็บแล้ว"}</Badge>
                  : taken >= v.quota ? <Badge>หมดแล้ว</Badge>
                  : <form action={collectCode}><input type="hidden" name="voucher_id" value={v.id} /><SubmitButton size="sm" aria-label={`เก็บโค้ด ${voucherTitle(v)} ${partner!.name}`}>เก็บ</SubmitButton></form>}
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">โค้ดในแอปพาร์ทเนอร์เป็นผู้จ่ายส่วนลด ยิมและเทรนเนอร์ได้ราคาเต็ม ใช้ได้ 1 โค้ดต่อรายการ ระบบเลือกโค้ดที่ลดมากที่สุดให้</p>
      </Panel>

      {ps.length > 0 && (
        <Panel className="flex flex-wrap items-center gap-3 p-4">
          <span className="text-sm text-muted">พาร์ทเนอร์</span>
          {ps.map((p) => <span key={p.id} className="flex items-center gap-2 text-sm"><PartnerMark name={p.name} color={p.color} logo={promoUrl(p.logo_path)} size={28} />{p.name}</span>)}
        </Panel>
      )}

      <Panel>
        <PanelHeader title="โฆษณาที่คุณเห็น" />
        <form action={setAdChoice} className="flex flex-col gap-2 p-4 text-[15px]">
          <label className="flex items-start gap-2"><input type="checkbox" name="use_goal" defaultChecked={pref?.use_goal !== false} className="mt-1 size-4" /><span>ใช้เป้าหมายจากแบบประเมิน (เช่น ลดไขมัน เพิ่มกล้าม) เลือกโฆษณาที่ตรงกับฉัน</span></label>
          <p className="text-xs text-muted">ผู้ลงโฆษณาไม่เห็นว่าคุณเป็นใคร ปิดแล้วจะเห็นเฉพาะโฆษณาที่แสดงกับทุกคน โฆษณามีป้าย “โฆษณา” เสมอ</p>
          <div><SubmitButton size="sm" variant="secondary">บันทึก</SubmitButton></div>
        </form>
      </Panel>
    </div>
  );
}
