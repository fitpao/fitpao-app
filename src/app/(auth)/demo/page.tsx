// DEMO BUILD ONLY (branch demo-6.63, never main): pick a role, no account or database needed.
import Link from "next/link";
import { ChevronRight, Dumbbell, HeartPulse, ShieldCheck, Store, UserRound } from "lucide-react";

export const metadata = { title: "ทดลองใช้งาน (เดโม)" };

const ROLES = [
  { key: "client", label: "ลูกค้า", hint: "มินท์ · โปรแกรมฝึก อาหาร แชทกับโค้ช", Icon: UserRound },
  { key: "trainer", label: "เทรนเนอร์", hint: "โค้ชต้น · ลูกค้า 3 คน ตรวจฟอร์ม", Icon: Dumbbell },
  { key: "gym", label: "ยิม", hint: "FitPao Gym อารีย์ · สแกนเข้า สมาชิก", Icon: Store },
  { key: "provider", label: "ผู้ให้บริการสุขภาพ", hint: "คลินิกกายภาพ ฟิตเป้า", Icon: HeartPulse },
  { key: "admin", label: "แอดมิน", hint: "หลังบ้าน ผู้ใช้ การเงิน สวิตช์ฟีเจอร์", Icon: ShieldCheck },
];

export default function DemoPage() {
  return (
    <>
      <h1 className="text-center text-[28px] font-semibold">ทดลองใช้งาน</h1>
      <p className="mt-1 mb-6 text-center text-[15px] text-pretty text-muted">
        โหมดเดโม ข้อมูลตัวอย่าง ไม่ต่อฐานข้อมูลจริง กดบันทึกได้แต่ระบบจะไม่เก็บ
      </p>
      <ul className="flex flex-col gap-3">
        {ROLES.map(({ key, label, hint, Icon }) => (
          <li key={key}>
            <Link
              href={`/demo/go/${key}`}
              prefetch={false}
              className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-4 shadow-[var(--shadow-card)] hover:border-brand"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-brand/10 text-brand-ink"><Icon size={22} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{label}</span>
                <span className="block text-sm text-muted">{hint}</span>
              </span>
              <ChevronRight size={20} className="text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
