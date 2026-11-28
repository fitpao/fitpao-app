import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "./globals.css";
import { siteUrl } from "@/lib/env";
import { PwaSetup } from "@/components/pwa/pwa-setup";

// ไอคอนแท็บ/หน้าจอโฮมและรูปตอนแชร์ลิงก์มาจากไฟล์ใน app/: icon.svg, favicon.ico, apple-icon.png, opengraph-image.png
function base() {
  try {
    return new URL(siteUrl());
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: base(),
  title: { default: "ฟิตเป้า — ฟิตตรงเป้า ก้าวไปด้วยกัน", template: "%s | ฟิตเป้า" },
  applicationName: "ฟิตเป้า",
  description: "ฟิตเป้า (fitpao) แพลตฟอร์มโค้ชออนไลน์: โปรแกรมฝึก แผนอาหาร ตรวจฟอร์ม และแชทกับเทรนเนอร์",
  openGraph: { siteName: "ฟิตเป้า", locale: "th_TH", type: "website" },
  // iPhone: "เพิ่มไปยังหน้าจอโฮม" เปิดเต็มจอ ชื่อใต้ไอคอนเป็น ฟิตเป้า (ไอคอนจาก app/apple-icon.png)
  appleWebApp: { capable: true, title: "ฟิตเป้า", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#14345C", // แถบสถานะมือถือเป็นสีกรมท่าของแบรนด์
  colorScheme: "light",
  viewportFit: "cover", // ใช้ทั้งจอบน iPhone ที่มีรอยบาก (แถบเมนูล่างเว้นที่ให้ขีด home ด้วย safe-area)
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // every page renders per request so its scripts carry that request's CSP nonce (lib/csp.ts, src/proxy.ts)
  await connection();
  return (
    <html lang="th">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* โหลดฟอนต์ด้วย <link> ให้ build ได้แม้ไม่มีอินเทอร์เน็ต — production จะย้ายไป next/font/google ก็ได้ */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Prompt:wght@500;600;700;800&family=IBM+Plex+Sans+Thai:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="min-h-dvh antialiased">
        {children}
        <PwaSetup />
      </body>
    </html>
  );
}
