import Link from "next/link";
import { AUDIT_LABEL, requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { PageHeader, Panel } from "@/components/ui/misc";

export const metadata = { title: "บันทึกการใช้งาน" };

function describe(action: string, d: Record<string, unknown>) {
  const parts: string[] = [];
  if (typeof d.reason === "string" && d.reason) parts.push(`“${d.reason}”`);
  if (typeof d.days === "number") parts.push(`${d.days} วัน`);
  if (typeof d.amount_satang === "number") parts.push(formatTHB(d.amount_satang));
  if (typeof d.note === "string" && d.note) parts.push(d.note);
  if (action === "new_invite_code" && typeof d.to === "string") parts.push(`→ ${d.to}`);
  if (typeof d.files === "number") parts.push(`${d.files} ไฟล์`);
  if (typeof d.feature === "string") parts.push(d.feature);
  return parts.join(" · ");
}

export default async function AdminAudit({ searchParams }: { searchParams: Promise<{ target?: string; action?: string }> }) {
  const sp = await searchParams;
  const { db } = await requireAdmin();
  let q = db.from("admin_audit").select("id, action, target_type, target_id, detail, created_at, admin:profiles!admin_audit_admin_id_fkey(full_name)").order("created_at", { ascending: false }).limit(200);
  if (sp.target && /^[0-9a-f-]{36}$/.test(sp.target)) q = q.eq("target_id", sp.target);
  if (sp.action && AUDIT_LABEL[sp.action]) q = q.eq("action", sp.action);
  const { data } = await q;
  const rows = data ?? [];
  const userIds = [...new Set(rows.filter((r) => r.target_type === "user" && r.target_id).map((r) => r.target_id as string))];
  const { data: users } = userIds.length ? await db.from("profiles").select("id, full_name").in("id", userIds) : { data: [] };
  const name = Object.fromEntries((users ?? []).map((u) => [u.id, u.full_name]));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="บันทึกการใช้งาน" description="ทุกการแก้ไขโดยผู้ดูแลระบบ และทุกครั้งที่เปิดดูข้อมูลสุขภาพ (แก้ไขหรือลบไม่ได้) · แสดงสูงสุด 200 รายการล่าสุด" />
      <nav aria-label="กรองตามการกระทำ" className="flex flex-wrap gap-1.5">
        <Link href="/admin/audit" className={`rounded-full border px-3 py-1 text-sm ${!sp.action ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted"}`}>ทั้งหมด</Link>
        {["view_health", "suspend", "assign_trainer", "refund_payment", "payout_paid", "erase_user", "data_edit"].map((a) => (
          <Link key={a} href={`/admin/audit?action=${a}`} className={`rounded-full border px-3 py-1 text-sm ${sp.action === a ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted"}`}>{AUDIT_LABEL[a]}</Link>
        ))}
      </nav>
      <Panel>
        {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีบันทึก</p> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-[15px]">
                <span className="w-32 shrink-0 text-sm text-muted">{formatDateTime(r.created_at)}</span>
                <span className="font-medium">{AUDIT_LABEL[r.action] ?? r.action}</span>
                {r.target_type === "user" && r.target_id && (
                  <Link href={`/admin/users/${r.target_id}`} className="text-brand-ink hover:underline">{name[r.target_id] ?? "ผู้ใช้"}</Link>
                )}
                <span className="text-sm text-muted">{describe(r.action, (r.detail ?? {}) as Record<string, unknown>)}</span>
                <span className="ml-auto text-sm text-muted">โดย {(one(r.admin) as { full_name: string } | null)?.full_name ?? "-"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
