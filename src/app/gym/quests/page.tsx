import Link from "next/link";
import { MonitorSmartphone } from "lucide-react";
import { requireGymStaff } from "@/lib/gym-data";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSwitches } from "@/lib/switches";
import { siteUrl } from "@/lib/env";
import { bangkok } from "@/lib/onsite";
import { checkinToken } from "@/lib/checkin-token";
import { MAX_GYM_QUESTS } from "@/lib/quests";
import { gymBoardFor, gymRewards, questList } from "@/lib/quest-data";
import { gymSaveQuest, gymToggleQuest } from "@/actions/gym-quests";
import { QrSvg } from "@/components/onsite/qr";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ภารกิจ" };
const time = (iso: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(iso));

export default async function GymQuestsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { gym } = await requireGymStaff();
  const owner = gym.role === "owner";
  const sp = await searchParams;
  const db = createAdminClient();
  const today = bangkok(Date.now()).date;
  const [sw, mine, rewards, board, todayCount, secret] = await Promise.all([
    getSwitches(), questList({ all: true, gym: gym.id }), gymRewards(gym.id), gymBoardFor(gym.id, today),
    db.from("gym_visits").select("id", { count: "exact", head: true }).eq("gym_id", gym.id).eq("day", today).eq("method", "qr").neq("status", "void"),
    db.from("gyms").select("checkin_secret").eq("id", gym.id).single(),
  ]);
  const url = `${siteUrl().replace(/\/$/, "")}/client/quests/in/${checkinToken(gym.id, secret.data!.checkin_secret as string)}`;
  const active = mine.filter((q) => q.active).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ภารกิจ" description="ลูกค้าที่เล่นภารกิจฟิตเป้าเช็คอินที่ยิมเพื่อเก็บแต้ม ยิมตั้งภารกิจของตัวเองพร้อมรางวัลที่เคาน์เตอร์ได้" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {!sw.quests && <p className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">ฟิตเป้ายังไม่เปิดภารกิจให้ลูกค้า รางวัลที่ให้ไปแล้วยังสแกนที่เคาน์เตอร์ได้</p>}

      {sw.quests && (
        <Panel className="flex flex-col items-start gap-4 p-4 sm:flex-row sm:items-center">
          <QrSvg text={url} label={`QR เช็คอินที่${gym.name}`} className="size-40" />
          <div className="flex min-w-0 flex-col gap-2 text-[15px]">
            <p className="font-semibold">จอเช็คอินหน้าเคาน์เตอร์</p>
            <p className="text-muted">วางแท็บเล็ตหรือมือถือไว้ที่เคาน์เตอร์ เปิดจอนี้ค้างไว้ ลูกค้าสแกนด้วยกล้องมือถือแล้วกดยืนยัน QR เปลี่ยนทุกนาที (รูปที่ถ่ายไปใช้ทีหลังไม่ได้) และไม่ใช่บัตรเข้ายิม</p>
            <p className="text-sm">เช็คอินด้วย QR วันนี้ <b className="num">{todayCount.count ?? 0}</b> คน</p>
            <Link href="/gym/quests/screen" className={buttonClass("primary", "md", "self-start")}><MonitorSmartphone size={18} aria-hidden /> เปิดจอเช็คอิน</Link>
          </div>
        </Panel>
      )}

      <Panel>
        <PanelHeader title="รางวัลภารกิจ" />
        <div className="grid grid-cols-2 gap-3 p-4">
          <div><p className="text-sm text-muted">รอใช้ที่ยิมนี้</p><p className="num text-2xl font-semibold">{rewards.ready}</p></div>
          <div><p className="text-sm text-muted">ใช้แล้วเดือนนี้</p><p className="num text-2xl font-semibold">{rewards.used}</p></div>
        </div>
        <p className="border-t border-line px-4 py-2 text-sm text-muted">ลูกค้าแสดงรหัสรางวัล 6 ตัว สแกนหรือพิมพ์ที่ช่องเดียวกับบัตรใน <Link href="/gym" className="font-medium text-brand-ink">เคาน์เตอร์</Link> ระบบบอกว่าให้ได้หรือไม่ และใช้ซ้ำไม่ได้</p>
        {rewards.recent.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {rewards.recent.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm"><span>{r.name} · {r.label}</span><span className="text-muted">{time(r.at)}</span></li>)}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ภารกิจของยิม" />
        {mine.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีภารกิจของยิม</p> : (
          <ul className="divide-y divide-line">
            {mine.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[15px]">
                <span className="min-w-0"><span className="flex flex-wrap items-center gap-2 font-medium">{q.title}<Badge tone={q.active ? "green" : "neutral"}>{q.active ? "เปิดอยู่" : "ปิด"}</Badge></span><span className="block text-sm text-muted">{q.description} · {q.reward_label}</span></span>
                {owner && <form action={gymToggleQuest}><input type="hidden" name="quest_id" value={q.id} /><SubmitButton size="sm" variant="secondary">{q.active ? "ปิด" : "เปิด"}</SubmitButton></form>}
              </li>
            ))}
          </ul>
        )}
        {owner && sw.quests && active < MAX_GYM_QUESTS && (
          <form action={gymSaveQuest} className="flex flex-col gap-3 border-t border-line p-4">
            <p className="font-medium">เพิ่มภารกิจ “ขาประจำ”</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Label hint="ต่อเดือน นับวันละครั้ง">เช็คอินกี่ครั้ง<Input name="target" type="number" min={3} max={20} defaultValue={5} required className="num" /></Label>
              <Label>รางวัล<Select name="reward_kind" defaultValue="daypass"><option value="daypass">บัตรเข้ายิมฟรี 1 วัน</option><option value="discount">ส่วนลดบัตรเข้ายิมครั้งถัดไป</option></Select></Label>
              <Label hint="ถ้าเลือกส่วนลด">ส่วนลด %<Input name="pct" type="number" min={5} max={50} defaultValue={20} className="num" /></Label>
            </div>
            <p className="text-xs text-muted">ลูกค้าได้รหัสรางวัลเมื่อครบ ใช้ที่เคาน์เตอร์ยิมนี้ภายใน 60 วัน ยิมเป็นผู้ให้รางวัลเอง ฟิตเป้าไม่เก็บค่าธรรมเนียม</p>
            <div><SubmitButton>เปิดภารกิจ</SubmitButton></div>
          </form>
        )}
      </Panel>

      {sw.quests && (
        <Panel>
          <PanelHeader title="กระดานยิม" />
          <div className="grid grid-cols-2 gap-3 p-4">
            <div><p className="text-sm text-muted">ผู้เล่นมาเมื่อวาน</p><p className="num text-2xl font-semibold">{board.yesterday}</p></div>
            <div><p className="text-sm text-muted">7 วันที่ผ่านมา (ครั้ง)</p><p className="num text-2xl font-semibold">{board.week}</p></div>
          </div>
          {board.regulars.length > 0 && <p className="border-t border-line px-4 py-2 text-sm">ขาประจำเดือนนี้: {board.regulars.map((r) => `${r.nickname} (${r.n})`).join(" · ")}</p>}
          <p className="border-t border-line px-4 py-2 text-xs text-muted">นับเฉพาะลูกค้าที่เล่นภารกิจ แสดงชื่อเล่นเฉพาะคนที่เลือกขึ้นกระดาน ไม่แสดงว่าใครอยู่ที่ยิมตอนนี้</p>
        </Panel>
      )}
    </div>
  );
}
