// FitPao brand assets (6.62). The logo files are rasters from the approved art in the 6.61 developer handoff
// (02-assets/logo): a vector master is still to be signed off, so nothing here is a redrawn vector.
// The 28 icon keys are the same as 6.61 (semantic keys unchanged); the pictures behind them are the Premium Soft 3D tiles.
export const LOGO = {
  wordmark: "/brand/fitpao-wordmark.webp",
  wordmarkWhite: "/brand/fitpao-wordmark-white.webp",
  lockup: "/brand/fitpao-lockup.webp",
  mark: "/brand/fitpao-mark.webp",
  markWhite: "/brand/fitpao-mark-white.webp",
  /** width ÷ height of the wordmark (1764 × 450) */
  ratio: 3.92,
  /** width ÷ height of the lockup with the tagline and swoosh (1764 × 651) */
  lockupRatio: 2.71,
  /** the lockup is as wide as the wordmark: its width for a given wordmark height */
  lockupRatioToWordmark: 3.92,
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
