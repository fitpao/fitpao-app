import { Clock, MapPin, Navigation } from "lucide-react";
import { buyGymProduct } from "@/actions/gym";
import { formatTHB } from "@/lib/format";
import { canBuy, KIND_LABEL, POLICY, type GymProduct, type GymProductKind } from "@/lib/gym";
import { directionsLink, mapsLink } from "@/lib/geo";
import type { PublicGym } from "@/lib/gym-data";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

const ORDER: GymProductKind[] = ["day", "member", "trainer", "pt"];
const unit = (p: GymProduct) =>
  p.kind === "day" ? `เข้าได้ 1 ครั้ง ภายใน ${p.days} วัน` : p.kind === "pt" ? `${p.entries} ครั้ง ภายใน ${p.days} วัน` : `${p.days} วัน เข้าได้ไม่จำกัด`;

/** a partner gym's page for a buyer: what it is, where, and what they can buy (the server checks again on buy) */
/** prices during a campaign the gym joined: list → discounted (per product) */
export type Deals = Record<string, { price: number; pct: number; title: string }>;
export function GymStore({ gym, products, buyer, deals = {} }: { gym: PublicGym; products: GymProduct[]; buyer: "client" | "trainer"; deals?: Deals }) {
  const at = gym.lat != null && gym.lng != null ? { lat: gym.lat, lng: gym.lng } : null;
  const groups = ORDER.map((k) => ({ k, items: products.filter((p) => p.kind === k && !canBuy(k, buyer, gym.trainer_policy)) })).filter((g) => g.items.length);
  return (
    <div className="flex flex-col gap-4">
      <Panel className="flex flex-col gap-2 p-4 text-[15px]">
        {gym.address && <p className="flex gap-2"><MapPin size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />{gym.address}</p>}
        {gym.open_hours && <p className="flex gap-2"><Clock size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />{gym.open_hours}</p>}
        {gym.amenities.length > 0 && <div className="flex flex-wrap gap-1.5">{gym.amenities.map((a) => <Badge key={a}>{a}</Badge>)}</div>}
        {at && (
          <div className="mt-1 flex flex-wrap gap-2">
            <a href={mapsLink(at)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>ดูบนแผนที่</a>
            <a href={directionsLink(at)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}><Navigation size={16} aria-hidden /> เส้นทาง</a>
          </div>
        )}
        {buyer === "trainer" && (
          <p className="mt-1 rounded-md bg-surface-2 px-3 py-2 text-sm">
            <span className="font-semibold">เทรนเนอร์ข้างนอก {POLICY[gym.trainer_policy].short} {POLICY[gym.trainer_policy].label}</span> · {POLICY[gym.trainer_policy].body}
          </p>
        )}
      </Panel>
      {groups.length === 0 ? (
        <Panel className="p-4 text-[15px] text-muted">ตอนนี้ยังไม่มีรายการที่คุณซื้อได้ที่ยิมนี้</Panel>
      ) : (
        groups.map((g) => (
          <Panel key={g.k}>
            <PanelHeader title={KIND_LABEL[g.k]} />
            <ul className="divide-y divide-line">
              {g.items.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-muted">{unit(p)}{p.note ? ` · ${p.note}` : ""}</p>
                  </div>
                  {deals[p.id] ? (
                    <span className="flex flex-col items-end leading-tight">
                      <span className="num text-lg font-semibold">{formatTHB(deals[p.id].price)}</span>
                      <span className="text-xs"><s className="num text-muted">{formatTHB(p.price_satang)}</s> <span className="font-medium text-green">−{deals[p.id].pct}% {deals[p.id].title}</span></span>
                    </span>
                  ) : <span className="num text-lg font-semibold">{formatTHB(p.price_satang)}</span>}
                  <form action={buyGymProduct}>
                    <input type="hidden" name="product_id" value={p.id} />
                    <input type="hidden" name="gym_id" value={gym.id} />
                    <SubmitButton size="sm">ซื้อ</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </Panel>
        ))
      )}
      <p className="text-xs text-muted">จ่ายผ่านแอป ได้บัตรพร้อม QR ทันที ยิมจะเห็นชื่อของคุณตอนสแกนเช็คอิน ยกเลิกและคืนเงินตามนโยบายของฟิตเป้า</p>
    </div>
  );
}
