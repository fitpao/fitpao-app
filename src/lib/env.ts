function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name} — copy .env.example to .env.local and fill it in.`);
  }
  return value;
}

// ต้องอ้าง process.env.X ตรง ๆ เพื่อให้ Next.js inline ค่า NEXT_PUBLIC_* ลงใน bundle ฝั่งเบราว์เซอร์
export const supabaseUrl = () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
export const supabasePublishableKey = () =>
  required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

export const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
export const appTimezone = () => process.env.APP_TIMEZONE ?? "Asia/Bangkok";
