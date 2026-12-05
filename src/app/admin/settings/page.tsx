import Link from "next/link";
import { Info, ShieldCheck } from "lucide-react";
import { requireAdmin, AUDIT_LABEL } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { one } from "@/lib/one";
import { DEFAULT_SWITCHES, isSwitchKey, SWITCH_INFO, SWITCH_KEYS, SWITCHES_MISSING, type SwitchKey } from "@/lib/features";
import { adminSetSwitch } from "@/actions/switches";
import { loginChecks } from "@/lib/login-security";
import { goLiveChecks } from "@/lib/go-live";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "สวิตช์ฟีเจอร์" };

interface Row { key: string; enabled: boolean; updated_at: string; by: { full_name: string } | { full_name: string }[] | null }
interface Change { id: number; action: string; target_id: string | null; detail: Record<string, unknown> | null; created_at: string; admin: { full_name: string } | { full_name: string }[] | null }

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  // admins only: requireAdmin() redirects everyone else (role is read from profiles on the server)
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const [rowsRes, historyRes, overview, limitsRes, transferRes] = await Promise.all([
    db.from("feature_switches").select("key, enabled, updated_at, by:profiles!feature_switches_updated_by_fkey(full_name)"),
    db.from("admin_audit").select("id, action, target_id, detail, created_at, admin:profiles!admin_audit_admin_id_fkey(full_name)").eq("target_type", "setting").order("created_at", { ascending: false }).limit(10),
    db.rpc("admin_overview"),
    db.from("rate_limits").select("bucket", { head: true, count: "exact" }).limit(1),
    // the newest migration (6.63) adds the account people transfer to
    db.from("transfer_account").select("account_no").eq("id", 1).maybeSingle(),
  ]);
  const login = loginChecks(process.env, !limitsRes.error);
  // the newest migration (6.63) adds the transfer account: when it is there, the database is up to date
  const live = goLiveChecks(process.env, !transferRes.error && !!transferRes.data, !!transferRes.data?.account_no);
  const liveWarn = live.filter((c) => c.state === "warn").length;
  const missing = !!rowsRes.error;
  const rows = new Map(((rowsRes.data ?? []) as Row[]).filter((r) => isSwitchKey(r.key)).map((r) => [r.key as SwitchKey, r]));
  const history = (historyRes.data ?? []) as Change[];
  const athleteSubs = Number((overview.data as { athlete_subs?: number } | null)?.athlete_subs ?? 0);
  const extra: Partial<Record<SwitchKey, string>> = { athlete: `ลูกค้าที่ใช้แพ็กนักกีฬาอยู่ตอนนี้ ${athleteSubs} คน` };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สวิตช์ฟีเจอร์" description="เปิดหรือปิดฟีเจอร์ทั้งระบบ มีผลกับทุกคนทันทีโดยไม่ต้องขึ้นเว็บใหม่ ทุกครั้งที่เปลี่ยนถูกบันทึกในบันทึกการใช้งาน" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {missing && <p role="alert" className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">{SWITCHES_MISSING}</p>}

      <Panel id="go-live">
        <PanelHeader title="ความพร้อมขึ้นระบบจริง" action={liveWarn ? <Badge tone="yellow">ต้องตั้งค่า {liveWarn} ข้อ</Badge> : <Badge tone="green">พร้อมทุกข้อ</Badge>} />
        <ul className="divide-y divide-line">
          {live.map((c) => (
            <li key={c.label} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="w-44 shrink-0 font-medium">{c.label}</span>
              <Badge tone={c.state === "ok" ? "green" : c.state === "warn" ? "yellow" : "neutral"}>{c.state === "ok" ? "พร้อม" : c.state === "warn" ? "ต้องตั้งค่า" : "ไม่บังคับ"}</Badge>
              <span className="min-w-0 flex-1 basis-60 text-muted">{c.detail}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-3 text-xs text-muted">อ่านจากค่าบนเซิร์ฟเวอร์ (บอกแค่ว่าตั้งแล้วหรือยัง ไม่แสดงค่า) · ขั้นตอนขึ้นระบบจริงอยู่ใน README หัวข้อ 6.57</p>
      </Panel>


      {SWITCH_KEYS.map((key) => {
        const info = SWITCH_INFO[key];
        const row = rows.get(key);
        const on = row ? row.enabled : DEFAULT_SWITCHES[key];
        const by = one(row?.by ?? null)?.full_name;
        return (
          <Panel key={key}>
            <div className="flex flex-wrap items-start justify-between gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{info.label}</h2>
                  <Badge tone={on ? "green" : "neutral"}>{on ? "เปิดอยู่" : "ปิดอยู่"}</Badge>
                  {info.phase && <Badge tone="yellow">{info.phase}</Badge>}
                  {info.locked && <Badge tone="neutral">กำลังย้ายเข้าแอป</Badge>}
                </div>
                <p className="mt-1 text-[15px] text-muted">{info.body}</p>
                {row?.updated_at && by && <p className="mt-1 text-xs text-muted">เปลี่ยนล่าสุด {formatDateTime(row.updated_at)} โดย {by}</p>}
                {info.needs?.length ? <p className="mt-1 text-xs text-muted">ต้องเปิด{info.needs.map((n) => SWITCH_INFO[n].label).join(" และ ")}ก่อน</p> : null}
              </div>
              <form action={adminSetSwitch} className="shrink-0">
                <input type="hidden" name="key" value={key} />
                <input type="hidden" name="enabled" value={on ? "off" : "on"} />
                {on ? (
                  info.confirmOff ? (
                    <ConfirmButton message={info.confirmOff} className={buttonClass("secondary", "sm", "text-red")}>
                      ปิด{info.label}
                    </ConfirmButton>
                  ) : (
                    <SubmitButton variant="secondary" size="sm" disabled={missing}>ปิด{info.label}</SubmitButton>
                  )
                ) : (
                  info.locked ? (
                    <p className="max-w-56 text-right text-sm text-muted">{info.locked}</p>
                  ) : (
                    <SubmitButton size="sm" disabled={missing}>เปิด{info.label}</SubmitButton>
                  )
                )}
              </form>
            </div>
            <dl className="grid gap-px border-t border-line bg-line sm:grid-cols-2">
              {([[true, "เมื่อเปิด", info.on], [false, "เมื่อปิด", info.off]] as const).map(([state, title, text]) => (
                <div key={title} className={`bg-surface px-4 py-3 text-sm ${on === state ? "" : "text-muted"}`}>
                  <dt className={`font-semibold ${on === state ? "text-ink" : ""}`}>{title}{on === state ? " (ตอนนี้)" : ""}</dt>
                  <dd className="mt-0.5">{text}</dd>
                </div>
              ))}
            </dl>
            {extra[key] && <p className="border-t border-line px-4 py-3 text-sm text-muted">{extra[key]}</p>}
          </Panel>
        );
      })}

      <p className="flex items-start gap-2 text-sm text-muted">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
        หน้านี้และการเปลี่ยนสวิตช์ทำได้เฉพาะบัญชีที่เป็นผู้ดูแลระบบ (role admin) เท่านั้น เว็บเบราว์เซอร์ของผู้ใช้อ่านค่าได้แต่แก้ไม่ได้
      </p>
      <p className="flex items-start gap-2 text-xs text-muted">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
        ปิดแล้วข้อมูลเดิมไม่ถูกลบ ฐานข้อมูลไม่รับการบันทึกผลเลือด ความดัน และยาใหม่ระหว่างที่หมวดนักกีฬาปิด
      </p>

      <Panel>
        <PanelHeader title="ความปลอดภัยการล็อกอิน" />
        <ul className="divide-y divide-line">
          {login.map((c) => (
            <li key={c.label} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="w-44 shrink-0 font-medium">{c.label}</span>
              <Badge tone={c.state === "ok" ? "green" : c.state === "warn" ? "yellow" : "neutral"}>{c.state === "ok" ? "พร้อม" : c.state === "warn" ? "ต้องตั้งค่า" : "ตรวจใน Supabase"}</Badge>
              <span className="min-w-0 flex-1 basis-60 text-muted">{c.detail}</span>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-4 py-3 text-xs text-muted">ตั้งค่าตาม README หัวข้อ 6.23 · ค่าใน Supabase (Captcha, รหัสที่เคยหลุด, จำนวนครั้ง) ตั้งด้วย scripts/supabase-auth-settings.mjs หรือในหน้า Supabase</p>
      </Panel>

      <Panel>
        <PanelHeader title="ประวัติการเปิดปิด" action={<Link href="/admin/audit?action=feature_off" className="text-sm font-medium text-brand-ink">ดูในบันทึกการใช้งาน</Link>} />
        {history.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ยังไม่เคยเปลี่ยน</p>
        ) : (
          <ul className="divide-y divide-line">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
                <span className="w-32 text-muted">{formatDateTime(h.created_at)}</span>
                <span className="font-medium">{AUDIT_LABEL[h.action] ?? h.action}</span>
                <span>{typeof h.detail?.feature === "string" ? h.detail.feature : h.target_id}</span>
                <span className="ml-auto text-muted">โดย {one(h.admin)?.full_name ?? "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
