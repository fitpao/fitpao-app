// FitPao brand assets (6.62). Logo files are exported from the approved handoff rasters (FitPao-Dev-Handoff-6.61/02-assets/logo)
// with only the colour fringe cleaned up — no redrawing. A master vector is still to come from the design team; until then the
// logo is a raster, never a fake SVG. 3D icons: one 192px light tile per key (soft3d tiles from the handoff where one exists,
// the older art recoloured to the new palette otherwise) — see the 6.62 report for the source of each key.
export const LOGO = {
  wordmark: "/brand/fitpao-wordmark.webp",
  wordmarkWhite: "/brand/fitpao-wordmark-white.webp",
  /** wordmark + "TRAIN • EAT • PROGRESS • COACH" + swoosh: sign-in and marketing only */
  lockup: "/brand/fitpao-lockup.webp",
  lockupWhite: "/brand/fitpao-lockup-white.webp",
  /** the app icon (no text): the ring, the lime segment and the dot */
  icon: "/brand/icon-192.png",
  wordmarkRatio: 960 / 245,
  lockupRatio: 1080 / 399,
} as const;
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
