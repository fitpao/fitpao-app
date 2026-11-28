"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";

/** asks the browser for the phone's position once, to sort by distance (nothing is stored) */
export function NearMe() {
  const router = useRouter();
  const sp = useSearchParams();
  const [msg, setMsg] = useState("");
  const on = !!sp.get("near");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant={on ? "primary" : "secondary"} onClick={() => {
        if (on) {
          const q = new URLSearchParams(sp.toString());
          q.delete("near");
          return router.push(`?${q}`);
        }
        if (!navigator.geolocation) return setMsg("เครื่องนี้ไม่รองรับตำแหน่ง");
        setMsg("กำลังหาตำแหน่ง…");
        navigator.geolocation.getCurrentPosition(
          (p) => {
            const q = new URLSearchParams(sp.toString());
            q.set("near", `${p.coords.latitude.toFixed(4)},${p.coords.longitude.toFixed(4)}`);
            setMsg("");
            router.push(`?${q}`);
          },
          () => setMsg("ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เลือกยิมหรือย่านแทนได้"),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
        );
      }}><LocateFixed size={16} aria-hidden /> {on ? "เรียงใกล้ฉันอยู่" : "ใกล้ฉัน"}</Button>
      {msg && <span className="text-sm text-muted">{msg}</span>}
    </div>
  );
}
