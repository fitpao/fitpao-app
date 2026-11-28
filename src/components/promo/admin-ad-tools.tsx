import { adminEditAd, adminHoldAd, adminReleaseAd, adminStopAd } from "@/actions/admin-promo";
import { AD_TONES, adHeld, CTAS, GOAL_LABEL } from "@/lib/promo";
import { Input, Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

/** the admin's tools on one ad (หลังบ้าน → ดีลและโฆษณา → โฆษณา): every message here is shown to the owner and kept in the audit log */
export interface AdminAd { id: string; status: string; held: boolean | null; headline: string; body: string | null; cta: string; tone: string; goals: string[]; gym_id: string | null }
const chip = "flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-navy/40";
const EDITABLE = ["review", "approved", "active", "paused"];

/** correct the wording, button, colour or audience instead of rejecting (dates and money stay as paid) */
export function AdEditForm({ r }: { r: AdminAd }) {
  if (!EDITABLE.includes(r.status)) return null;
  const owner = r.gym_id ? "gym" : "trainer";
  return (
    <details className="w-full rounded-lg border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-brand-ink">แก้ไขข้อความหรือกลุ่มเป้าหมาย</summary>
      <form action={adminEditAd} className="grid gap-3 border-t border-line p-3 sm:grid-cols-2">
        <input type="hidden" name="ad_id" value={r.id} />
        <Label>หัวข้อ<Input name="headline" defaultValue={r.headline} required minLength={4} maxLength={40} /></Label>
        <Label>รายละเอียด<Input name="body" defaultValue={r.body ?? ""} maxLength={80} /></Label>
        <Label>ปุ่ม<Select name="cta" defaultValue={r.cta}>{CTAS[owner].map((c) => <option key={c}>{c}</option>)}</Select></Label>
        <Label>สี<Select name="tone" defaultValue={r.tone}>{Object.entries(AD_TONES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Label>
        <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
          <legend className="text-sm font-medium">ใครเห็น (ไม่เลือก = ลูกค้าทุกคน)</legend>
          <div className="flex flex-wrap gap-2">{Object.entries(GOAL_LABEL).map(([k, v]) => <label key={k} className={chip}><input type="checkbox" name="goals" value={k} defaultChecked={r.goals.includes(k)} className="sr-only" />{v}</label>)}</div>
        </fieldset>
        <Label className="sm:col-span-2" hint="เจ้าของโฆษณาเห็นข้อความนี้และได้รับแจ้งเตือน">แก้อะไร เพราะอะไร
          <Input name="note" required minLength={2} maxLength={300} placeholder="เช่น ตัดคำว่า การันตี ออก เพราะห้ามรับประกันผลลัพธ์" />
        </Label>
        <div className="sm:col-span-2"><SubmitButton size="sm">บันทึกการแก้ไข</SubmitButton></div>
      </form>
    </details>
  );
}

/** pause for now with a reason (only the team turns it back on), let it run again, or end it for good */
export function AdStateForms({ r }: { r: AdminAd }) {
  if (r.status !== "active" && r.status !== "paused") return null;
  const held = adHeld(r);
  return (
    <div className="flex w-full flex-col gap-2">
      {held ? (
        <form action={adminReleaseAd} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="ad_id" value={r.id} />
          <Input name="note" maxLength={300} placeholder="ข้อความถึงเจ้าของ (ไม่บังคับ)" className="h-9 min-w-0 flex-1 basis-56" aria-label="ข้อความถึงเจ้าของ" />
          <SubmitButton size="sm">ให้แสดงต่อ</SubmitButton>
        </form>
      ) : (
        <form action={adminHoldAd} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="ad_id" value={r.id} />
          <Input name="note" required minLength={2} maxLength={300} placeholder="เหตุผลที่หยุด (เจ้าของเห็น)" className="h-9 min-w-0 flex-1 basis-56" aria-label="เหตุผลที่หยุดชั่วคราว" />
          <SubmitButton size="sm" variant="secondary">หยุดชั่วคราว</SubmitButton>
        </form>
      )}
      <details>
        <summary className="cursor-pointer text-sm text-red">ยกเลิกถาวร</summary>
        <form action={adminStopAd} className="mt-2 flex flex-wrap items-center gap-2">
          <input type="hidden" name="ad_id" value={r.id} />
          <Input name="note" required minLength={2} maxLength={300} placeholder="เหตุผลที่ยกเลิก (เจ้าของเห็น)" className="h-9 min-w-0 flex-1 basis-56" aria-label="เหตุผลที่ยกเลิก" />
          <SubmitButton size="sm" variant="secondary">ยกเลิกโฆษณานี้</SubmitButton>
        </form>
        <p className="mt-1 text-xs text-muted">ยกเลิกแล้วเปิดกลับไม่ได้ ไม่คืนเงินอัตโนมัติ ถ้าต้องคืนให้บันทึกแยก</p>
      </details>
    </div>
  );
}
