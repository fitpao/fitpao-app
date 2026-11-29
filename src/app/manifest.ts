import type { MetadataRoute } from "next";

// "ติดตั้งแอป" / "เพิ่มไปยังหน้าจอโฮม": ชื่อ ไอคอน สีตาม CI ฟิตเป้า และหน้าที่เปิดเมื่อแตะไอคอน
// service worker อยู่ที่ public/sw.js (หน้าออฟไลน์ public/offline.html), การ์ดสอนติดตั้งอยู่ที่ components/pwa
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ฟิตเป้า (fitpao)",
    short_name: "ฟิตเป้า",
    description: "ฟิตตรงเป้า ก้าวไปด้วยกัน · โค้ชออนไลน์ โปรแกรมฝึก แผนอาหาร ตรวจฟอร์ม",
    lang: "th",
    dir: "ltr",
    start_url: "/?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F8F7FC",
    theme_color: "#FFFFFF",
    categories: ["health", "fitness", "lifestyle"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android crops icons to a circle/squircle: these are full-bleed purple with the ring inside the 80% safe zone (FitPao 6.62)
      { src: "/brand/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
