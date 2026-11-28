"use client";

// The 3D picture on the right of a page's navy header band (README 6.56): picked from the page's address, so every
// page that uses PageHeader gets the picture of its section without each page choosing one. Decoration only.
import { usePathname } from "next/navigation";
import { Icon3D, type BrandIcon } from "@/components/brand";

// the four pictures added with the V5 look (6.49) are drawn in another style: the band uses the original set (6.60)
const ORIGINAL: Partial<Record<BrandIcon, BrandIcon>> = { assessment: "formcheck", gift: "promo", bell: "chat", profile: "idcard" };

/** a path segment → the picture for pages under it (the last segment that has one wins: /trainer/clients/x/supplements → supplement) */
const BY_SEGMENT: Record<string, BrandIcon> = {
  wallet: "wallet", passes: "wallet", quests: "quest", find: "find", deals: "gift", gyms: "gym", body: "body", meals: "meal",
  workouts: "workout", online: "workout", programs: "workout", exercises: "workout", "form-check": "formcheck", "form-checks": "formcheck",
  supplements: "supplement", reports: "chart", report: "chart", intake: "assessment", billing: "package", packages: "package", chat: "chat",
  notify: "bell", account: "profile", privacy: "profile", athlete: "results", health: "results", onsite: "calendar", assess: "assessment",
  wellness: "wellness", clients: "users", users: "users", trainers: "users", earnings: "wallet", money: "wallet", payouts: "wallet",
  payments: "wallet", revenue: "chart", sales: "chart", data: "chart", rank: "medal", reviews: "medal", tools: "tools", settings: "tools",
  prices: "price", pricing: "price", sell: "tag", promo: "promo", "ai-images": "promo", profile: "idcard", "profile-requests": "idcard",
  verify: "idcard", pdpa: "idcard", info: "gym", setup: "gym", cases: "assessment", audit: "assessment", legal: "assessment",
  planner: "meal", "meal-plans": "meal", history: "calendar", card: "idcard", forms: "assessment", provider: "wellness", invoice: "price",
  "pick-for-program": "users", gym: "gym", trainer: "users", admin: "chart", client: "workout",
};

export function BandArt({ icon }: { icon?: BrandIcon }) {
  const path = usePathname() ?? "";
  const segs = path.split("/").filter(Boolean);
  let pick = icon;
  for (let i = segs.length - 1; !pick && i >= 0; i--) pick = BY_SEGMENT[segs[i]];
  if (!pick) return null;
  pick = ORIGINAL[pick] ?? pick;
  return (
    <span aria-hidden className="band-art pointer-events-none absolute -top-1 right-1 rotate-[-8deg] md:top-3 md:right-6">
      <Icon3D name={pick} size={80} className="size-[58px] md:size-[80px]" />
    </span>
  );
}
