import { adminSaveGym } from "@/actions/gyms";
import { Input, Label, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export interface GymRow {
  id: string; name: string; area: string | null; address: string | null; lat: number | null; lng: number | null; maps_url: string | null;
  open_hours: string | null; amenities: string[]; counter_price_satang: number; status: "active" | "hidden"; created_at: string; updated_at: string;
}

/** add (no gym) or edit one gym; the position comes from a Google Maps link or typed coordinates */
export function GymForm({ gym }: { gym?: GymRow }) {
  const pos = gym?.maps_url ?? (gym?.lat != null ? `${gym.lat}, ${gym.lng}` : "");
  return (
    <form action={adminSaveGym} className="flex flex-col gap-3 p-4">
      {gym && <input type="hidden" name="gym_id" value={gym.id} />}
      <input type="hidden" name="back" value="/admin/gyms" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label>ชื่อยิม<Input name="name" defaultValue={gym?.name} minLength={2} maxLength={80} required /></Label>
        <Label hint="เช่น อารีย์ ทองหล่อ">ย่าน / เขต<Input name="area" defaultValue={gym?.area ?? ""} maxLength={60} /></Label>
      </div>
      <Label>ที่อยู่<Input name="address" defaultValue={gym?.address ?? ""} maxLength={300} /></Label>
      <Label
        hint={
          <>
            ใน Google Maps เปิดหมุดของยิม → แชร์ → คัดลอกลิงก์ แล้ววางที่นี่ หรือกดค้างที่หมุดแล้วคัดลอกตัวเลขพิกัด (เช่น 13.7563, 100.5018)
            ใช้ตรวจเช็คอินด้วยตำแหน่งมือถือและเรียงยิมใกล้ตัว เว้นว่างได้ ใส่ภายหลังได้
          </>
        }
      >
        ตำแหน่ง (ลิงก์ Google Maps หรือพิกัด)
        <Input name="maps" defaultValue={pos} maxLength={500} placeholder="https://maps.app.goo.gl/…" inputMode="url" />
      </Label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Label hint="เช่น ทุกวัน 06:00–22:00">เวลาเปิด<Input name="open_hours" defaultValue={gym?.open_hours ?? ""} maxLength={60} /></Label>
        <Label hint="สำหรับยิมที่ยังไม่ขายในแอป 0 = ไม่ทราบ">ค่าเข้าหน้าเคาน์เตอร์ (บาท)<Input name="counter_price" type="number" min={0} max={10000} defaultValue={gym ? gym.counter_price_satang / 100 : 0} className="num" /></Label>
      </div>
      <Label hint="คั่นด้วยจุลภาค เช่น ฟรีเวท, คาร์ดิโอ, ห้องอาบน้ำ, ที่จอดรถ (สูงสุด 15)">
        สิ่งอำนวยความสะดวก
        <Textarea name="amenities" defaultValue={gym?.amenities.join(", ") ?? ""} rows={2} />
      </Label>
      <div><SubmitButton size="sm">{gym ? "บันทึก" : "เพิ่มยิม"}</SubmitButton></div>
    </form>
  );
}
