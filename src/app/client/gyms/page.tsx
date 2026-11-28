import Link from "next/link";
import { notFound } from "next/navigation";
import { Ticket } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { partnerGyms } from "@/lib/gym-data";
import { GymList } from "@/components/gyms/gym-list";
import { PageHeader } from "@/components/ui/misc";
import { adsFor, campaignBadges } from "@/lib/promo-data";
import { blendAds } from "@/lib/promo";
import { buttonClass } from "@/components/ui/button";

export const metadata = { title: "ยิมพาร์ทเนอร์" };

export default async function ClientGymsPage() {
  const me = await requireRole("client");
  if (!(await getSwitches()).gyms) notFound();
  const gyms = await partnerGyms();
  // campaign badges are prices, not ads; a gym's paid place is inside the list (README 6.43): the 2nd, with a small "โฆษณา"
  const [dayDeals, memberDeals, ads] = await Promise.all([campaignBadges({ gyms: gyms.map((g) => g.id) }, "day"), campaignBadges({ gyms: gyms.map((g) => g.id) }, "member"), adsFor("search", me.id, 1, "gym", gyms.map((g) => g.id))]);
  const deals = new Map([...dayDeals, ...memberDeals].sort((a, b) => a[1].pct - b[1].pct));
  const rows = blendAds(gyms, ads.map((a) => gyms.find((g) => g.id === a.gym_id)).filter((g): g is (typeof gyms)[number] => !!g), (g) => g.id);
  const adHref = new Map(ads.map((a) => [a.gym_id as string, a.href]));
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="ยิมพาร์ทเนอร์" description="ซื้อบัตรเข้ายิม สมาชิก หรือ PT ของยิมในแอป แล้วสแกน QR ที่เคาน์เตอร์" action={<Link href="/client/wallet" className={buttonClass("secondary", "sm")}><Ticket size={16} aria-hidden /> กระเป๋าของฉัน</Link>} />
      <GymList gyms={rows.map((r) => r.item)} ads={new Map(rows.filter((r) => r.ad).map((r) => [r.item.id, adHref.get(r.item.id)!]))} base="/client/gyms" deals={deals} />
      {ads.length > 0 && <p className="text-xs text-muted">ยิมที่มีคำว่า “โฆษณา” เป็นพื้นที่ที่ยิมซื้อ ลำดับอื่นไม่ขาย</p>}
    </div>
  );
}
