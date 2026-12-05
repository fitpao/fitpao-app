import Link from "next/link";
import { BellRing, ChevronRight, Plus, Search } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayISO, formatThaiDate } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { packState, type OwnPack } from "@/lib/own-packs";
import { AdminNotice } from "@/components/admin/notice";
import { buttonClass } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "สมาชิกของฉัน" };

type Row = OwnPack & { member_name: string; member_phone: string | null; title: string; price_satang: number; client_id: string | null };

/**
 * สมาชิกของฉัน (README 6.71): everyone the trainer sold a package to outside the app — sessions left, expiry, who to
 * remind to renew — and one tap to use a session with the member's signature.
 */
export default async function MembersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; q?: string; show?: string }> }) {
  const me = await requireRole("trainer");
  const sp = await searchParams;
  const today = todayISO();
  const { data, error } = await (await createClient()).from("own_packs")
    .select("id, status, sessions, used, starts_on, expires_on, member_name, member_phone, title, price_satang, client_id")
    .eq("trainer_id", me.id).order("created_at", { ascending: false }).limit(500);
  const all = ((data ?? []) as Row[]).map((k) => ({ ...k, st: packState(k, today) }));
  // one line per member: their newest package
  const byMember = new Map<string, (typeof all)[number]>();
  for (const k of all) { const key = k.client_id ?? k.member_name.toLowerCase(); if (!byMember.has(key)) byMember.set(key, k); }
  const q = (sp.q ?? "").trim().toLowerCase();
  let list = [...byMember.values()].filter((k) => !q || k.member_name.toLowerCase().includes(q) || (k.member_phone ?? "").includes(q));
  const live = list.filter((k) => k.status === "active" && !k.st.expired && !k.st.done);
  const soon = live.filter((k) => k.st.renewSoon);
  if (sp.show !== "all") list = list.filter((k) => k.status === "active" && !k.st.expired && !k.st.done || k.st.renewSoon);
  const tab = (key: string | undefined, label: string) => <Link href={key ? `?show=${key}` : "?"} aria-current={(sp.show ?? "") === (key ?? "") ? "page" : undefined} className={`rounded-[9px] px-3 py-1.5 text-sm ${(sp.show ?? "") === (key ?? "") ? "bg-surface font-semibold shadow-sm" : "text-muted"}`}>{label}</Link>;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สมาชิกของฉัน" description="แพ็กที่คุณขายเองนอกแอป: เหลือกี่ครั้ง หมดเมื่อไร ตัดครั้งพร้อมให้สมาชิกเซ็น และเตือนต่ออายุ" action={<Link href="/trainer/members/new" className={buttonClass("primary", "sm")}><Plus size={16} aria-hidden /> เพิ่มสมาชิก</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error ?? (error ? "ยังใช้ไม่ได้: แอดมินต้องรันไฟล์ SQL 20261222000000_own_members_launch.sql ก่อน" : undefined)} />
      <section className="grid grid-cols-3 gap-3">
        <div className="rounded-[12px] border border-line bg-surface px-4 py-3"><p className="text-sm text-muted">สมาชิกใช้งานอยู่</p><p className="num font-display text-2xl font-semibold">{live.length}</p></div>
        <div className={`rounded-[12px] border px-4 py-3 ${soon.length ? "border-yellow bg-yellow-soft" : "border-line bg-surface"}`}><p className="text-sm text-muted">ใกล้หมด ควรชวนต่อ</p><p className="num font-display text-2xl font-semibold">{soon.length}</p></div>
        <div className="rounded-[12px] border border-line bg-surface px-4 py-3"><p className="text-sm text-muted">ยอดขายแพ็กเดือนนี้</p><p className="num font-display text-2xl font-semibold">{formatTHB(all.filter((k) => k.starts_on.slice(0, 7) === today.slice(0, 7) && k.status !== "canceled").reduce((a, k) => a + Number(k.price_satang), 0))}</p></div>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex gap-1 rounded-[12px] bg-surface-2 p-1">{tab(undefined, "ใช้งานอยู่")}{tab("all", "ทั้งหมด")}</nav>
        <form className="relative ml-auto"><Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden /><input name="q" defaultValue={sp.q} placeholder="ค้นชื่อหรือเบอร์" className="h-10 w-56 rounded-md border border-line bg-surface pr-3 pl-9 text-[15px]" />{sp.show && <input type="hidden" name="show" value={sp.show} />}</form>
      </div>
      <Panel>
        <PanelHeader title={sp.show === "all" ? "สมาชิกทั้งหมด" : "สมาชิกที่ใช้งานอยู่"} />
        {list.length === 0 ? <div className="p-4"><EmptyState title="ยังไม่มีสมาชิก" body="เพิ่มลูกค้าที่ซื้อแพ็กกับคุณโดยตรง แล้วตัดครั้งพร้อมให้ลูกค้าเซ็นในแอป" action={<Link href="/trainer/members/new" className={buttonClass("secondary", "sm")}>เพิ่มสมาชิกคนแรก</Link>} /></div> : (
          <ul className="divide-y divide-line">
            {list.map((k) => (
              <li key={k.id}>
                <Link href={`/trainer/members/${k.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{k.member_name} <span className="font-normal text-muted">· {k.title}</span>{k.client_id && <span className="ml-1.5 text-xs text-brand-ink">ในแอป</span>}</p>
                    <p className="num text-xs text-muted">{k.st.left != null ? `เหลือ ${k.st.left}/${k.sessions} ครั้ง` : "เหมาช่วงเวลา"}{k.expires_on ? ` · หมด ${formatThaiDate(k.expires_on, "short")}` : ""}</p>
                  </div>
                  {k.st.renewSoon ? <Badge tone="yellow"><BellRing size={12} aria-hidden /> ใกล้หมด</Badge> : k.st.live ? <Badge tone="green">{k.st.label}</Badge> : <Badge tone="neutral">{k.st.label}</Badge>}
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
