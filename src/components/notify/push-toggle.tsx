"use client";

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { removePushSubscription, savePushSubscription } from "@/actions/notify-prefs";

const b64ToBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** turn notifications on this phone or browser on and off (Web Push, README 6.45) */
export function PushToggle({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<"loading" | "unsupported" | "ios-home" | "denied" | "on" | "off">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !publicKey) return setState(ios && !standalone ? "ios-home" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, [publicKey]);

  async function turnOn() {
    setBusy(true);
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey!) });
      const r = await savePushSubscription(sub.toJSON());
      if (!r.ok) { await sub.unsubscribe(); setMsg(r.error ?? "เปิดไม่สำเร็จ"); return; }
      setState("on");
      setMsg("เปิดแล้ว ลองดูแจ้งเตือนทดสอบที่เพิ่งส่งไป");
    } catch {
      setMsg("เปิดไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }
  async function turnOff() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  const note = {
    loading: "กำลังตรวจ…",
    unsupported: "เบราว์เซอร์นี้ยังไม่รองรับ ใช้ Chrome บน Android หรือแอปที่ติดตั้งบน iPhone",
    "ios-home": "iPhone: กดปุ่มแชร์ → เพิ่มลงหน้าจอโฮม แล้วเปิดฟิตเป้าจากไอคอน จึงเปิดแจ้งเตือนได้",
    denied: "เครื่องนี้ปิดแจ้งเตือนของฟิตเป้าไว้ เปิดได้ที่การตั้งค่าเบราว์เซอร์/มือถือ",
    on: "เปิดอยู่บนเครื่องนี้",
    off: "เด้งบนหน้าจอแม้ไม่ได้เปิดแอป",
  }[state];
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Smartphone size={22} className="shrink-0 text-brand-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">แจ้งเตือนบนมือถือเครื่องนี้</p>
        <p className="text-sm text-muted">{msg ?? note}</p>
      </div>
      {(state === "on" || state === "off") && (
        <button type="button" role="switch" aria-checked={state === "on"} aria-label="แจ้งเตือนบนมือถือเครื่องนี้" disabled={busy} onClick={state === "on" ? turnOff : turnOn}
          className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${state === "on" ? "bg-green" : "bg-[#cfc8e3]"}`}>
          <span className={`inline-block size-6 rounded-full bg-white shadow transition-transform ${state === "on" ? "translate-x-7" : "translate-x-1"}`} />
        </button>
      )}
    </div>
  );
}
