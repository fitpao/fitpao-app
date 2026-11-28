import { adminSetGraphic } from "@/actions/admin-promo";
import { UploadForm } from "@/components/promo/upload-form";
import { SubmitButton } from "@/components/ui/submit-button";
import { GRAPHIC_SIZE } from "@/lib/promo";

/**
 * Admin: the graphic for one home card (README 6.54) — upload a picture made for it, or take it off to go back to the
 * drawn card. Each kind has the size of the drawn card it replaces (GRAPHIC_SIZE); the app adds the label on top.
 */
export function GraphicField({ kind, id, has }: { kind: "campaign" | "ad" | "sponsor"; id: string; has: boolean }) {
  const folder = ({ campaign: "campaigns", ad: "ads", sponsor: "sponsors" } as const)[kind];
  return (
    <details className="rounded-[16px] border border-line px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-brand-ink">{has ? "รูปกราฟิก: ใช้อยู่ · เปลี่ยน/เอาออก" : "ใส่รูปกราฟิกแทนการ์ด"}</summary>
      <div className="flex flex-col gap-3 pt-3">
        <UploadForm action={adminSetGraphic} folder={folder} label="รูปกราฟิก" submit="ใช้รูปนี้" className="flex flex-col gap-3"
          hint={`สัดส่วน ${GRAPHIC_SIZE[kind].ratio} (${GRAPHIC_SIZE[kind].px} px) เท่าการ์ดเดิม JPG/PNG/WebP ไม่เกิน 2 MB · รูปอื่นจะถูกครอปตรงกลาง ใส่ข้อความในรูปได้ ${kind === "campaign" ? "แอปแปะ “เหลือ x วัน” ให้มุมซ้ายบน" : "แอปแปะป้าย “โฆษณา” ให้มุมซ้ายบนเสมอ"} · ส่วนสำคัญอย่าชิดขอบ`}>
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
        </UploadForm>
        {has && (
          <form action={adminSetGraphic}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="remove" value="1" />
            <SubmitButton size="sm" variant="secondary">เอารูปออก (กลับไปใช้การ์ดเดิม)</SubmitButton>
          </form>
        )}
      </div>
    </details>
  );
}
