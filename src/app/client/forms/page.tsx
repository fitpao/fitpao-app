import Link from "next/link";
import { ChevronRight, FileText, ReceiptText } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { formsOf, receiptsOf } from "@/lib/paperwork-data";
import { formatDateTime, formatThaiDate, todayISO } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { packState, type OwnPack } from "@/lib/own-packs";
import { one } from "@/lib/one";
import { formatTHB } from "@/lib/format";
import { DOC_TITLE } from "@/lib/trainer-receipt";
import { AdminNotice } from "@/components/admin/notice";
import { buttonClass } from "@/components/ui/button";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "เอกสารจากเทรนเนอร์" };

/** forms the trainer asked the client to fill in, and the trainer's receipts (README 6.67) */
export default async function ClientFormsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("client");
  const sp = await searchParams;
  const [forms, receipts, own] = await Promise.all([
    formsOf({ client: me.id }), receiptsOf({ client: me.id }),
    // packages bought from the coach directly (README 6.71)
    (await createClient()).from("own_packs").select("id, title, status, sessions, used, starts_on, expires_on, trainer:profiles!own_packs_trainer_id_fkey(full_name)").eq("client_id", me.id).neq("status", "canceled").order("created_at", { ascending: false }).limit(20),
  ]);
  const today = todayISO();
  // asking a trainer for a receipt / tax invoice (README 6.71)
  const { data: reqData, error: reqErr } = await (await createClient()).from("receipt_requests").select("id, doc_type, what, status, reason, receipt_id, created_at, trainer:profiles!receipt_requests_trainer_id_fkey(full_name)").eq("client_id", me.id).order("created_at", { ascending: false }).limit(30);
  const reqs = (reqErr ? [] : reqData ?? []) as unknown as { id: string; doc_type: string; what: string; status: string; reason: string | null; receipt_id: string | null; created_at: string; trainer: { full_name: string } | { full_name: string }[] | null }[];
  const list = (forms ?? []).filter((f) => f.status !== "canceled");
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="เอกสารจากเทรนเนอร์" description="แพ็กที่ซื้อกับโค้ชโดยตรง แบบฟอร์มที่โค้ชขอให้กรอก และใบเสร็จที่โค้ชออกให้คุณ" action={<Link href="/client/forms/request" className={buttonClass("secondary", "sm")}>ขอใบเสร็จ/ใบกำกับภาษี</Link>} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {reqs.length > 0 && (
        <Panel>
          <PanelHeader title="คำขอใบเสร็จของฉัน" />
          <ul className="divide-y divide-line">
            {reqs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.doc_type === "tax_invoice" ? "ใบกำกับภาษี" : "ใบเสร็จ"} · {r.what}</p>
                  <p className="num text-xs text-muted">{one(r.trainer)?.full_name ?? "เทรนเนอร์"} · ขอ {formatDateTime(r.created_at)}{r.status === "declined" && r.reason ? ` · ${r.reason}` : ""}</p>
                </div>
                {r.status === "done" && r.receipt_id ? <Link href={`/receipts/trainer/${r.receipt_id}`} className={buttonClass("secondary", "sm")}>เปิดเอกสาร</Link> : r.status === "declined" ? <Badge tone="red">ออกให้ไม่ได้</Badge> : <Badge tone="yellow">รอเทรนเนอร์ออก</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {!!own.data?.length && (
        <Panel>
          <PanelHeader title="แพ็กเทรนที่ซื้อกับโค้ชโดยตรง" />
          <ul className="divide-y divide-line">
            {(own.data as unknown as (OwnPack & { title: string; trainer: { full_name: string } | { full_name: string }[] | null })[]).map((k) => {
              const st = packState(k, today);
              return (
                <li key={k.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{k.title} <span className="font-normal text-muted">· {one(k.trainer)?.full_name ?? "โค้ช"}</span></p>
                    <p className="num text-xs text-muted">{st.left != null ? `เหลือ ${st.left}/${k.sessions} ครั้ง` : `เทรนแล้ว ${k.used} ครั้ง`}{k.expires_on ? ` · หมด ${formatThaiDate(k.expires_on, "short")}` : ""}</p>
                  </div>
                  <Badge tone={st.renewSoon ? "yellow" : st.live ? "green" : "neutral"}>{st.label}</Badge>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      <Panel>
        <PanelHeader title="แบบฟอร์ม" />
        {list.length === 0 ? <div className="p-4"><EmptyState title="ยังไม่มีแบบฟอร์ม" /></div> : (
          <ul className="divide-y divide-line">
            {list.map((r) => (
              <li key={r.id}>
                <Link href={`/client/forms/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-ink"><FileText size={18} aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.title}</p>
                    <p className="num text-xs text-muted">{r.trainer?.full_name ?? "เทรนเนอร์"} · {r.status === "sent" ? `ส่งมา ${formatDateTime(r.sent_at)}` : `ส่งแล้ว ${r.done_at ? formatDateTime(r.done_at) : ""}`}</p>
                  </div>
                  {r.status === "sent" ? <Badge tone="yellow">รอกรอก</Badge> : <Badge tone="green">ส่งแล้ว</Badge>}
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel>
        <PanelHeader title="ใบเสร็จจากเทรนเนอร์" />
        {!receipts?.length ? <div className="p-4"><EmptyState title="ยังไม่มีใบเสร็จ" body="ใบเสร็จค่าแพ็กเกจที่จ่ายผ่านแอป ดูได้ที่หน้าแพ็กเกจ/กระเป๋าของคุณ" /></div> : (
          <ul className="divide-y divide-line">
            {receipts.map((r) => (
              <li key={r.id}>
                <Link href={`/receipts/trainer/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted"><ReceiptText size={18} aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{DOC_TITLE[r.doc_type]} <span className="num font-normal text-muted">{r.doc_no}</span></p>
                    <p className="num text-xs text-muted">{r.seller.name} · {formatThaiDate(r.issued_on, "short")}</p>
                  </div>
                  <span className="num shrink-0 font-semibold">{formatTHB(r.total_satang, { decimals: true })}</span>
                  {r.status === "void" && <Badge tone="red">ยกเลิก</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
