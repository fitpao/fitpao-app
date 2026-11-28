/**
 * A coach's own price for online packages (README 6.31). The admin sets the packages and their prices at
 * /admin/packages: that is the standard price (ราคากลาง). A coach may ask for more, with why and the proof; once the
 * admin approves, that coach's clients pay the coach's price. Never below the package price (if the admin later
 * raises a package above it, clients pay the package price) nor above ONLINE_PRICE_MAX_TIMES times it.
 * Safe in the browser (no database code; the loaders are in coach-prices-data.ts). Money in satang.
 */
import type { Package } from "@/types/db";
import { proofError, type PriceAsk } from "@/lib/pricing";

export const ONLINE_PRICE_MAX_TIMES = 5;

export interface OnlinePriceAsk extends Pick<PriceAsk, "reason" | "link" | "files"> {
  prices: { package_id: string; price: number }[];
}

/** what a coach's client pays for a package: the coach's approved price, never below the package price */
export const coachPrice = (pkg: Pick<Package, "price_satang">, coach?: number | null) =>
  pkg.price_satang > 0 && coach && coach > pkg.price_satang ? coach : pkg.price_satang;

export type PricedPackage = Package & { standard_satang: number; coach_price: boolean };
/** packages as one coach's client sees them (`coach`: package id → the coach's approved price) */
export const pricePackages = (pkgs: Package[], coach: Map<string, number>): PricedPackage[] =>
  pkgs.map((p) => {
    const price = coachPrice(p, coach.get(p.id));
    return { ...p, price_satang: price, standard_satang: p.price_satang, coach_price: price > p.price_satang };
  });

/**
 * What a client is shown (README 6.33): one price per package, the one they pay. Once the coach's price is approved
 * the standard price is not shown to that coach's clients anywhere (nor sent to the page); only the trainer and the
 * admin see both.
 */
export const packagesClientSees = (pkgs: Package[], coach: Map<string, number>): Package[] =>
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropping the standard price on purpose
  pricePackages(pkgs, coach).map(({ standard_satang, coach_price, ...p }) => p);

const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;
export const onlineCap = (pkg: Pick<Package, "price_satang">) => pkg.price_satang * ONLINE_PRICE_MAX_TIMES;

/**
 * null when the request can go to the admin, else what to tell the coach. `pkgs`: the packages on sale (standard
 * prices); `current`: the coach's prices now (package id → satang).
 */
export function onlineAskError(pkgs: Package[], current: Map<string, number>, a: OnlinePriceAsk): string | null {
  if (!a.prices.length) return "ใส่ราคาใหม่อย่างน้อย 1 แพ็กเกจ";
  const seen = new Set<string>();
  let changed = false;
  for (const x of a.prices) {
    const pkg = pkgs.find((p) => p.id === x.package_id);
    if (!pkg || !pkg.is_active || pkg.price_satang <= 0 || seen.has(x.package_id)) return "แพ็กเกจนี้ขอปรับราคาไม่ได้ ลองโหลดหน้าใหม่";
    seen.add(x.package_id);
    if (!Number.isInteger(x.price) || x.price <= 0) return `${pkg.name}: ใส่ราคาเป็นตัวเลข`;
    if (x.price < pkg.price_satang) return `${pkg.name}: ต่ำกว่าราคากลาง (${baht(pkg.price_satang)}) ไม่ได้`;
    if (x.price > onlineCap(pkg)) return `${pkg.name}: สูงสุด ${baht(onlineCap(pkg))} (${ONLINE_PRICE_MAX_TIMES} เท่าของราคากลาง)`;
    if (x.price !== coachPrice(pkg, current.get(pkg.id))) changed = true;
  }
  if (!changed) return "ราคาเท่าที่ใช้อยู่ ยังไม่มีแพ็กเกจไหนเปลี่ยน";
  return proofError(a);
}

/** may still be approved: every package still on sale, not below its price today, not above the cap */
export const onlineAskStillOk = (pkgs: Package[], a: Pick<OnlinePriceAsk, "prices">) =>
  a.prices.length > 0 &&
  a.prices.every((x) => {
    const pkg = pkgs.find((p) => p.id === x.package_id);
    return !!pkg && pkg.is_active && pkg.price_satang > 0 && x.price >= pkg.price_satang && x.price <= onlineCap(pkg);
  });

/** the form sends one field per package (`price_<id>`, baht); only the packages the coach changed are asked for */
export function pricesFromForm(pkgs: Package[], current: Map<string, number>, get: (k: string) => FormDataEntryValue | null) {
  const out: { package_id: string; price: number }[] = [];
  for (const p of pkgs) {
    const raw = String(get(`price_${p.id}`) ?? "").replace(/[,\s฿]/g, "");
    if (!raw) continue;
    const price = /^\d{1,7}$/.test(raw) ? Number(raw) * 100 : NaN;
    if (price === coachPrice(p, current.get(p.id))) continue;
    out.push({ package_id: p.id, price });
  }
  return out;
}
