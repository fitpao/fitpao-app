"use client";

import { useState } from "react";
import { createAd } from "@/actions/promo";
import { AD_MIN_DAILY, AD_MAX_DAYS, AD_TONES, CTAS, GOAL_LABEL, adFlags, estViews, type AdTone } from "@/lib/promo";
import { AdCard } from "@/components/promo/cards";
import { Input, Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

/** a new ad with a live preview; it goes to the admin's review, payment comes after it passes */
export function AdForm({ as, owner }: { as: "gym" | "trainer"; owner: string }) {
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [cta, setCta] = useState<string>(CTAS[as][0]);
  const [tone, setTone] = useState<AdTone>("navy");
  const [daily, setDaily] = useState(AD_MIN_DAILY / 100);
  const [days, setDays] = useState(7);
  const flags = adFlags(`${headline} ${body}`);
  return (
    <form action={createAd} className="flex flex-col gap-3">
      <input type="hidden" name="as" value={as} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label>ตำแหน่ง<Select name="placement" defaultValue="home"><option value="home">หน้าแรก · แบนเนอร์ดีลพิเศษ</option><option value="search">ในรายการหาเทรนเนอร์/ยิม (การ์ดเหมือนผลค้นหา มีคำว่า โฆษณา)</option></Select></Label>
        <Label>ปุ่ม<Select name="cta" value={cta} onChange={(e) => setCta(e.target.value)}>{CTAS[as].map((c) => <option key={c}>{c}</option>)}</Select></Label>
        <Label hint="สั้น ชัด บอกสิ่งที่ลูกค้าได้">หัวข้อ<Input name="headline" required minLength={4} maxLength={40} value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder={as === "gym" ? "เช่น ฟรีเวทครบ เปิดถึงห้าทุ่ม" : "เช่น มือใหม่เริ่มกับโค้ช สอนท่าให้ถูก"} /></Label>
        <Label hint="ไม่ใส่ก็ได้">รายละเอียด<Input name="body" maxLength={80} value={body} onChange={(e) => setBody(e.target.value)} /></Label>
        <Label>สี<Select name="tone" value={tone} onChange={(e) => setTone(e.target.value as AdTone)}>{Object.entries(AD_TONES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select></Label>
        <div className="grid grid-cols-2 gap-3">
          <Label hint={`ขั้นต่ำ ฿${AD_MIN_DAILY / 100}`}>งบต่อวัน (บาท)<Input name="daily" type="number" min={AD_MIN_DAILY / 100} max={10000} required value={daily} onChange={(e) => setDaily(Number(e.target.value))} className="num" /></Label>
          <Label hint={`1–${AD_MAX_DAYS}`}>จำนวนวัน<Input name="days" type="number" min={1} max={AD_MAX_DAYS} required value={days} onChange={(e) => setDays(Number(e.target.value))} className="num" /></Label>
        </div>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-sm font-medium">ใครเห็น <span className="font-normal text-muted">(ไม่เลือก = ลูกค้าทุกคน)</span></legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(GOAL_LABEL).map(([k, l]) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:text-white">
              <input type="checkbox" name="goals" value={k} className="sr-only" />เป้าหมาย{l}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-muted">ประมาณ <b className="num text-ink">{estViews(Math.round(daily * 100)).toLocaleString("th-TH")}</b> ครั้งที่เห็นต่อวัน · รวม <b className="num text-ink">฿{(daily * days || 0).toLocaleString("th-TH")}</b> · ตัวเลขเป็นค่าประมาณ</p>
      <div className="flex flex-col gap-1.5"><span className="text-sm font-medium">ตัวอย่างที่ลูกค้าเห็น</span><AdCard headline={headline || "หัวข้อโฆษณา"} body={body} cta={cta} tone={tone} owner={owner} /></div>
      {flags.length > 0 && <p className="rounded-md bg-yellow-soft px-3 py-2 text-sm">ทีมงานจะดูคำเหล่านี้เป็นพิเศษ: {flags.join(", ")} โฆษณาบริการสุขภาพไม่ควรอ้างผลเป็นตัวเลขหรือรับประกันผลลัพธ์</p>}
      <p className="text-xs text-muted">ทีมงานตรวจก่อน ผ่านแล้วค่อยชำระเงิน (ไม่ผ่านไม่เสียเงิน) แสดงตามวันที่กำหนดนับจากวันชำระ หยุดชั่วคราวได้แต่วันยังนับ ไม่ใส่เบอร์โทร ไลน์ หรือลิงก์</p>
      <div><SubmitButton>ส่งให้ทีมงานตรวจ</SubmitButton></div>
    </form>
  );
}
