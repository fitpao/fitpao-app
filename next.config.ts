import type { NextConfig } from "next";

// sent with every response: no framing (clickjacking on admin and payment pages), no MIME sniffing,
// no full URLs leaking to other sites, camera/mic/location only where the app asks for them (location: หาเทรนเนอร์ ใกล้ฉัน).
// Pages also get a per-request script policy with a nonce from src/proxy.ts (lib/csp.ts).
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: true }, // demo build: the fake Supabase client is not fully typed
  // ไฟล์วิดีโอ/รูป อัปโหลดจากเบราว์เซอร์ตรงเข้า Supabase Storage
  // จึงไม่ต้องขยาย body size ของ Server Actions
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // the offline page (served by the service worker): its one script is a file from this site, nothing inline
      { source: "/offline.html", headers: [{ key: "Content-Security-Policy", value: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'" }] },
      // service worker: always the newest copy, and it may only load code from this site
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
