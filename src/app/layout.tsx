import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "./globals.css";
import { siteUrl } from "@/lib/env";
import { PwaSetup } from "@/components/pwa/pwa-setup";

// ไอคอนแท็บ/หน้าจอโฮมและรูปตอนแชร์ลิงก์มาจากไฟล์ใน app/: icon.png, favicon.ico, apple-icon.png, opengraph-image.png (FitPao 6.62)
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
  themeColor: "#FFFFFF", // แถบสถานะมือถือ: ขาว ต่อกับแถบบนของแอป (FitPao 6.62)
  colorScheme: "light",
  viewportFit: "cover", // ใช้ทั้งจอบน iPhone ที่มีรอยบาก (แถบเมนูล่างเว้นที่ให้ขีด home ด้วย safe-area)
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // every page renders per request so its scripts carry that request's CSP nonce (lib/csp.ts, src/proxy.ts)
  await connection();
  return (
    <html lang="th">
      <head>
        {/* ฟอนต์ Barlow (อังกฤษ/ตัวเลข) และ Kanit (ไทย) อยู่ในเว็บนี้เอง (public/fonts, globals.css) ไม่เรียก Google Fonts:
            build ได้โดยไม่มีอินเทอร์เน็ต และไม่ส่งข้อมูลผู้ใช้ไปที่อื่น — โหลดล่วงหน้าเฉพาะน้ำหนักที่ใช้บ่อย */}
        <link rel="preload" href="/fonts/kanit/Kanit-Regular.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/barlow/Barlow-400.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body className="min-h-dvh antialiased">
        {children}
        {/* DEMO BUILD ONLY: switch role from any page */}
        <a href="/demo" className="fixed right-2 bottom-[92px] z-50 rounded-full bg-ink/85 px-3 py-1.5 text-[11px] font-semibold text-white shadow-[var(--shadow-card)] md:bottom-4">เดโม · เปลี่ยนบทบาท</a>
        <PwaSetup />
      </body>
    </html>
  );
}
