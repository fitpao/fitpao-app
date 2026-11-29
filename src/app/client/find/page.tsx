import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, ChevronRight, Home, MapPin, Medal } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { formatTHB } from "@/lib/format";
import { km, latLngFromText } from "@/lib/geo";
import { RANKS } from "@/lib/rank";
import { findTrainers } from "@/lib/find-data";
import { activeGyms } from "@/lib/onsite-data";
import { NearMe } from "@/components/onsite/near-me";
import { RatingLine } from "@/components/reviews/stars";
import { adsFor, campaignBadges } from "@/lib/promo-data";
import { blendAds } from "@/lib/promo";
import { Input, Select } from "@/components/ui/field";
import { Badge, PageHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "หาเทรนเนอร์" };
const when = (t: number) => new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(t));

export default async function FindPage({ searchParams }: { searchParams: Promise<{ gym?: string; s?: string; where?: string; max?: string; near?: string }> }) {
  const me = await requireRole("client");
  const sw = await getSwitches();
  if (!sw.find || !sw.onsite) notFound();
  const sp = await searchParams;
  const near = sp.near ? latLngFromText(sp.near) : null;
  const where = sp.where === "gym" || sp.where === "mobile" ? sp.where : undefined;
  const max = Number(sp.max) > 0 ? Math.round(Number(sp.max) * 100) : undefined;
  const [list, gyms] = await Promise.all([findTrainers({ gym: sp.gym || undefined, specialty: sp.s?.trim() || undefined, where, maxRate: max, near }), activeGyms()]);
  // paid places inside the list (README 6.43): only trainers already in these results, at the 2nd and 6th place
  const [deals, ads] = await Promise.all([campaignBadges({ trainers: list.map((t) => t.id) }, "pack"), adsFor("search", me.id, 2, "trainer", list.map((t) => t.id))]);
  const adOf = new Map(ads.map((a) => [a.trainer_id as string, a]));
  const rows = blendAds(list, ads.map((a) => list.find((t) => t.id === a.trainer_id)).filter((t): t is (typeof list)[number] => !!t), (t) => t.id);
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="หาเทรนเนอร์" description="เทรนเนอร์ที่ยืนยันตัวตนกับฟิตเป้าแล้ว เทรนตัวต่อตัวที่ยิมหรือที่บ้านคุณ จ่ายในแอป นัดเวลาเอง" />
      <form className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="search">
        {near && <input type="hidden" name="near" value={sp.near} />}
        <Select name="gym" defaultValue={sp.gym ?? ""} aria-label="ยิม" className="col-span-2 sm:col-span-1"><option value="">ทุกยิม</option>{gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
        <Select name="where" defaultValue={where ?? ""} aria-label="สถานที่"><option value="">ที่ยิมหรือที่บ้าน</option><option value="gym">ที่ยิม</option><option value="mobile">มาหาที่บ้าน</option></Select>
        <Input name="s" defaultValue={sp.s ?? ""} placeholder="เช่น ลดไขมัน" aria-label="ความเชี่ยวชาญ" />
        <Input name="max" type="number" min={0} defaultValue={sp.max ?? ""} placeholder="งบต่อครั้ง ฿" aria-label="งบต่อครั้ง" className="num" />
        <button type="submit" className={buttonClass("secondary", "md")}>ค้นหา</button>
      </form>
      <NearMe />
      {list.length === 0 ? (
        <p className="rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 text-[15px] text-muted">ยังไม่พบเทรนเนอร์ตามที่เลือก ลองเปลี่ยนตัวกรอง</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map(({ item: t, ad }) => (
            <li key={t.id}>
              <Link href={ad ? adOf.get(t.id)!.href : `/client/find/${t.id}${sp.near ? `?near=${encodeURIComponent(sp.near)}` : ""}`} className="flex items-start gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 hover:bg-surface-2" data-ad={ad ? "" : undefined}>
                <span className="grid size-12 shrink-0 place-items-center rounded-full text-lg font-semibold" style={{ background: RANKS[t.rank].soft, color: RANKS[t.rank].color }}>{[...t.name.replace(/^โค้ช/, "").trim()][0] ?? "?"}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-semibold">{t.name}<Badge tone="neutral"><Medal size={12} aria-hidden /> {RANKS[t.rank].label}</Badge>{ad && <span className="text-xs font-medium text-muted">โฆษณา</span>}</span>
                  <RatingLine stats={t.reviews} className="mt-0.5" />
                  {(ad ? adOf.get(t.id)!.headline : t.headline) && <span className="block text-[15px]">{ad ? adOf.get(t.id)!.headline : t.headline}</span>}
                  {t.specialties.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{t.specialties.slice(0, 4).map((s) => <Badge key={s}>{s}</Badge>)}</span>}
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted">
                    {t.gyms.slice(0, 2).map((g) => <span key={g.id} className="inline-flex items-center gap-1"><MapPin size={13} aria-hidden />{g.name}{g.away != null ? ` · ${km(g.away)}` : ""}</span>)}
                    {t.mobile && <span className="inline-flex items-center gap-1"><Home size={13} aria-hidden />มาหาที่บ้าน{t.mobile.area ? ` (${t.mobile.area})` : ""}{t.mobile.reaches === false ? " · นอกพื้นที่คุณ" : ""}</span>}
                    {t.next && <span className="inline-flex items-center gap-1"><CalendarClock size={13} aria-hidden />ว่าง {when(t.next)}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right"><span className="num block font-semibold">{formatTHB(t.price.rate)}</span><span className="text-xs text-muted">ต่อครั้ง</span>{deals.get(t.id) && <span className="mt-0.5 block text-xs font-medium text-green">แพ็กลด {deals.get(t.id)!.pct}%</span>}</span>
                <ChevronRight size={18} className="mt-1 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {ads.length > 0 && <p className="text-xs text-muted">การ์ดที่มีคำว่า “โฆษณา” เป็นพื้นที่ที่เทรนเนอร์ซื้อ ลำดับอื่นไม่ขาย</p>}
    </div>
  );
}
