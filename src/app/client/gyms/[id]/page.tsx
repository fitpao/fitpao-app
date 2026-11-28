import { publicPic } from "@/lib/self-edit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { partnerGym } from "@/lib/gym-data";
import { GymStore } from "@/components/gyms/gym-store";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { gymBoardFor, questList } from "@/lib/quest-data";
import { joinsOf, today as promoToday } from "@/lib/promo-data";
import { campaignPrice } from "@/lib/promo";
import { PROMO_ITEM } from "@/lib/payments/gym-orders";
import type { GymProductKind } from "@/lib/gym";

export const metadata = { title: "ยิม" };

export default async function ClientGymPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireRole("client");
  if (!(await getSwitches()).gyms) notFound();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const found = await partnerGym(id);
  if (!found) notFound();
  // a campaign the gym joined: the price each product sells at now (checked again at checkout)
  const deals: Record<string, { price: number; pct: number; title: string }> = {};
  if ((await getSwitches()).ads) {
    const joins = (await joinsOf({ gyms: [found.gym.id] })).get(found.gym.id) ?? [];
    for (const p of found.products) {
      const item = PROMO_ITEM[p.kind as GymProductKind];
      const pr = item ? campaignPrice(p.price_satang, item, joins, promoToday()) : null;
      if (pr?.pct) deals[p.id] = { price: pr.price, pct: pr.pct, title: pr.campaignTitle! };
    }
  }
  // quests: earlier days only, counts + opted-in nicknames; the gym's own quests
  const quests = (await getSwitches()).quests;
  const [board, gymQuests] = quests ? await Promise.all([gymBoardFor(found.gym.id), questList({ gym: found.gym.id })]) : [null, []];
  return (
    <div className="flex flex-col gap-4">
      <Link href="/client/gyms" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> ยิมทั้งหมด</Link>
      {/* the owner's own cover, logo and words (README 6.43) */}
      {found.gym.cover_path && <div role="img" aria-label={`รูปยิม ${found.gym.name}`} data-cover="" className="h-40 rounded-3xl bg-surface-2 bg-cover bg-center md:h-52" style={{ backgroundImage: `url(${publicPic("gym-photos", found.gym.cover_path)})` }} />}
      <div className="flex items-center gap-3">
        {found.gym.logo_path && <span className="size-14 shrink-0 rounded-2xl border border-line bg-surface-2 bg-cover bg-center" style={{ backgroundImage: `url(${publicPic("gym-photos", found.gym.logo_path)})` }} aria-hidden />}
        <div className="min-w-0 flex-1"><PageHeader title={found.gym.name} description={found.gym.area ?? undefined} /></div>
      </div>
      {found.gym.about && <p className="text-[15px] whitespace-pre-line">{found.gym.about}</p>}
      <AdminNotice error={sp.error} />
      <GymStore gym={found.gym} products={found.products} buyer="client" deals={deals} />
      {board && (
        <Panel>
          <PanelHeader title="กระดานยิม" action={<Link href="/client/quests" className="text-sm font-medium text-brand-ink">ภารกิจของฉัน</Link>} />
          <div className="grid grid-cols-2 gap-3 p-4">
            <div><p className="text-sm text-muted">ผู้เล่นมาเมื่อวาน</p><p className="num text-2xl font-semibold">{board.yesterday}</p></div>
            <div><p className="text-sm text-muted">7 วันที่ผ่านมา (ครั้ง)</p><p className="num text-2xl font-semibold">{board.week}</p></div>
          </div>
          {board.regulars.length > 0 && <p className="border-t border-line px-4 py-2 text-sm">ขาประจำเดือนนี้: {board.regulars.map((r) => `${r.nickname} (${r.n})`).join(" · ")}</p>}
          {gymQuests.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {gymQuests.map((q) => <li key={q.id} className="px-4 py-2.5 text-[15px]"><span className="flex flex-wrap items-center gap-2 font-medium">{q.title}<Badge tone="blue">ภารกิจของยิม</Badge></span><span className="block text-sm text-muted">{q.description} · {q.reward_label}</span></li>)}
            </ul>
          )}
          <p className="border-t border-line px-4 py-2 text-xs text-muted">นับเฉพาะคนที่เล่นภารกิจ ไม่แสดงว่าใครอยู่ที่ยิมตอนนี้ · เช็คอินด้วยการสแกน QR ที่เคาน์เตอร์ (ไม่ใช่บัตรเข้ายิม)</p>
        </Panel>
      )}
    </div>
  );
}
