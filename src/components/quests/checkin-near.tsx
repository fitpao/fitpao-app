"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, LocateFixed, MapPin, XCircle } from "lucide-react";
import { gpsCheckin, type CheckinState } from "@/actions/quests";
import { km, metres } from "@/lib/geo";
import { VISIT_RADIUS_M } from "@/lib/quests";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/misc";

interface G { id: string; name: string; area: string | null; lat: number; lng: number; partner: boolean }

/**
 * Location check-in: the phone's position is asked for only when the client presses the button, compared here to
 * list the nearest gyms, and sent to the server only with "เช็คอิน" (which checks it again and keeps only the distance).
 */
export function CheckinNear({ gyms, done }: { gyms: G[]; done: string[] }) {
  const [state, action, pending] = useActionState<CheckinState, FormData>(gpsCheckin, null);
  const [pos, setPos] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const locate = () => {
    setErr(null);
    if (!navigator.geolocation) return setErr("มือถือนี้ไม่รองรับตำแหน่ง ใช้การสแกน QR ที่เคาน์เตอร์ยิมพันธมิตรแทน");
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); setBusy(false); },
      (e) => { setErr(e.code === e.PERMISSION_DENIED ? "ไม่ได้อนุญาตให้ใช้ตำแหน่ง เปิดได้ที่การตั้งค่าเบราว์เซอร์ หรือสแกน QR ที่เคาน์เตอร์แทน" : "หาตำแหน่งไม่สำเร็จ ลองอีกครั้ง"); setBusy(false); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  const near = pos ? gyms.map((g) => ({ ...g, d: metres(pos, g) })).sort((a, b) => a.d - b.d).slice(0, 5) : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant={pos ? "secondary" : "primary"} onClick={locate} disabled={busy}><LocateFixed size={18} aria-hidden /> {busy ? "กำลังหาตำแหน่ง…" : pos ? "หาตำแหน่งใหม่" : "หายิมใกล้ฉัน"}</Button>
        <span className="text-xs text-muted">ใช้ตำแหน่งเฉพาะตอนกด ไม่เก็บตำแหน่งของคุณ เก็บแค่ยิมและระยะห่าง</span>
      </div>
      {err && <p role="alert" className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">{err}</p>}
      {pos && (
        <form action={action} className="flex flex-col gap-2">
          <input type="hidden" name="lat" value={pos.lat} />
          <input type="hidden" name="lng" value={pos.lng} />
          <input type="hidden" name="accuracy" value={pos.accuracy} />
          {near.length === 0 ? <p className="text-sm text-muted">ยังไม่มียิมที่ปักหมุดไว้</p> : (
            <ul className="divide-y divide-line rounded-[16px] border border-line">
              {near.map((g) => {
                const inRange = g.d <= VISIT_RADIUS_M;
                const today = done.includes(g.id);
                return (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium"><MapPin size={14} aria-hidden />{g.name}{g.partner && <Badge tone="blue">พันธมิตร</Badge>}</span>
                      <span className="block text-xs text-muted">{km(g.d)}{g.area ? ` · ${g.area}` : ""}{g.partner ? " · สแกน QR ที่เคาน์เตอร์ได้แต้มมากกว่า" : ""}</span>
                    </span>
                    {today ? <Badge tone="green">วันนี้แล้ว</Badge>
                      : <Button type="submit" name="gym_id" value={g.id} size="sm" variant={inRange ? "primary" : "secondary"} disabled={!inRange || pending}>{inRange ? "เช็คอิน" : `ต้องอยู่ใน ${VISIT_RADIUS_M} ม.`}</Button>}
                  </li>
                );
              })}
            </ul>
          )}
          {pos.accuracy > 100 && <p className="text-xs text-muted">ตำแหน่งคลาดเคลื่อนประมาณ {Math.round(pos.accuracy)} ม. เปิด GPS หรือออกไปใกล้หน้าต่างจะแม่นขึ้น</p>}
        </form>
      )}
      {state && (
        <div role="status" aria-live="polite" className={`flex items-start gap-2 rounded-[16px] p-3 ${state.ok ? "bg-green-soft" : "bg-red-soft"}`}>
          {state.ok ? <CheckCircle2 size={22} className="shrink-0 text-green" aria-hidden /> : <XCircle size={22} className="shrink-0 text-red" aria-hidden />}
          <div><p className={`font-semibold ${state.ok ? "text-green" : "text-red"}`}>{state.title}</p>{state.detail && <p className="text-sm">{state.detail}</p>}</div>
        </div>
      )}
    </div>
  );
}
