// ฟิตเป้า (FitPao) brand files (README 6.62, UX/UI handoff 6.61).
// Logo: the approved gradient wordmark "FitPao" whose "o" is the target ring with a lime segment. It is the approved
// RASTER master (02-assets/logo), used as an image — not redrawn and not wrapped as a fake vector; a clean vector
// redraw is still to come before store / trademark use. The white logo and the ring mark are cut from the same master.
export const LOGO = {
  wordmark: { src: "/brand/wordmark.webp", width: 600, height: 153 },
  wordmarkWhite: { src: "/brand/wordmark-white.webp", width: 600, height: 153 },
  lockup: { src: "/brand/lockup.webp", width: 720, height: 266 },
  mark: "/brand/mark.webp",
  markWhite: "/brand/mark-white.webp",
} as const;
// 3D service icons (256 px, transparent): 15 cut from the approved soft-3D tiles, 13 the 6.61 set moved onto the
// purple / lime palette (no new art for them yet). Wellness is the heart (never the lotus).
export type BrandIcon = "workout" | "meal" | "body" | "formcheck" | "supplement" | "results" | "chat" | "package" | "gym" | "find" | "wallet" | "calendar" | "qr" | "promo" | "medal" | "tools" | "idcard" | "quest" | "users" | "chart" | "tag" | "trophy" | "price" | "wellness" | "assessment" | "gift" | "bell" | "profile";
export const ICON: Record<BrandIcon, string> = {
  workout: "/brand/icons/workout.webp",
  meal: "/brand/icons/meal.webp",
  body: "/brand/icons/body.webp",
  formcheck: "/brand/icons/formcheck.webp",
  supplement: "/brand/icons/supplement.webp",
  results: "/brand/icons/results.webp",
  chat: "/brand/icons/chat.webp",
  package: "/brand/icons/package.webp",
  gym: "/brand/icons/gym.webp",
  find: "/brand/icons/find.webp",
  wallet: "/brand/icons/wallet.webp",
  calendar: "/brand/icons/calendar.webp",
  qr: "/brand/icons/qr.webp",
  promo: "/brand/icons/promo.webp",
  medal: "/brand/icons/medal.webp",
  tools: "/brand/icons/tools.webp",
  idcard: "/brand/icons/idcard.webp",
  quest: "/brand/icons/quest.webp",
  users: "/brand/icons/users.webp",
  chart: "/brand/icons/chart.webp",
  tag: "/brand/icons/tag.webp",
  trophy: "/brand/icons/trophy.webp",
  price: "/brand/icons/price.webp",
  wellness: "/brand/icons/wellness.webp",
  assessment: "/brand/icons/assessment.webp",
  gift: "/brand/icons/gift.webp",
  bell: "/brand/icons/bell.webp",
  profile: "/brand/icons/profile.webp",
};
