import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { Avatar, Badge, PageHeader, Panel } from "@/components/ui/misc";

export const metadata = { title: "ผู้ใช้" };

const PER_PAGE = 30;
const ROLES = [
  { v: "", label: "ทั้งหมด" },
  { v: "trainer", label: "เทรนเนอร์" },
  { v: "client", label: "ลูกค้า" },
  { v: "admin", label: "ผู้ดูแล" },
];
const STATUSES = [
  { v: "", label: "ทุกสถานะ" },
  { v: "pending", label: "เทรนเนอร์รออนุมัติ" },
  { v: "active", label: "ใช้งานได้" },
  { v: "suspended", label: "ถูกระงับ" },
  { v: "no_trainer", label: "ลูกค้าไม่มีเทรนเนอร์" },
  { v: "no_package", label: "ลูกค้าไม่มีแพ็กเกจ" },
];
const ROLE_BADGE = { trainer: { t: "เทรนเนอร์", tone: "blue" }, client: { t: "ลูกค้า", tone: "neutral" }, admin: { t: "ผู้ดูแล", tone: "yellow" } } as const;

interface Row {
  id: string; role: keyof typeof ROLE_BADGE; full_name: string; email: string; phone: string | null; created_at: string; last_sign_in_at: string | null;
  suspended_at: string | null; approved_at: string | null; erased_at: string | null; trainer_id: string | null; trainer_name: string | null; client_count: number; package_name: string | null;
  package_tier: string | null; period_end: string | null; total: number;
}

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string; role?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  const { db } = await requireAdmin();
  const q = (sp.q ?? "").slice(0, 80);
  const role = ROLES.some((r) => r.v === sp.role) ? sp.role || null : null;
  const status = STATUSES.some((s) => s.v === sp.status) ? sp.status || null : null;
  const page = Math.max(1, Number(sp.page) || 1);
  const { data, error } = await db.rpc("admin_user_list", { p_search: q || null, p_role: role, p_status: status, p_limit: PER_PAGE, p_offset: (page - 1) * PER_PAGE });
  const rows = (data ?? []) as Row[];
  const total = Number(rows[0]?.total ?? 0);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (o: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const m = { q, role, status, page: 1, ...o };
    Object.entries(m).forEach(([k, v]) => v && !(k === "page" && v === 1) && p.set(k, String(v)));
    return `/admin/users${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ผู้ใช้" description={`${total.toLocaleString("th-TH")} บัญชี${q ? ` ที่ตรงกับ “${q}”` : ""}`} />

      <form action="/admin/users" className="flex flex-wrap gap-2">
        {role && <input type="hidden" name="role" value={role} />}
        {status && <input type="hidden" name="status" value={status} />}
        <div className="relative min-w-60 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
          <input name="q" defaultValue={q} placeholder="ชื่อ อีเมล เบอร์โทร หรือรหัสเชิญ" aria-label="ค้นหาผู้ใช้" className="h-10 w-full rounded-md border border-line bg-surface pr-3 pl-9 text-[15px] focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none" />
        </div>
        <button type="submit" className="h-10 rounded-md bg-brand-fill px-4 text-[15px] font-medium text-on-brand">ค้นหา</button>
      </form>
      <div className="flex flex-col gap-2">
        <nav aria-label="ประเภทบัญชี" className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <Link key={r.v} href={href({ role: r.v || null })} aria-current={(role ?? "") === r.v ? "true" : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${(role ?? "") === r.v ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}>{r.label}</Link>
          ))}
        </nav>
        <nav aria-label="สถานะ" className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <Link key={s.v} href={href({ status: s.v || null })} aria-current={(status ?? "") === s.v ? "true" : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${(status ?? "") === s.v ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted hover:text-ink"}`}>{s.label}</Link>
          ))}
        </nav>
      </div>

      {error && <p role="alert" className="rounded-md bg-red-soft px-4 py-2.5 text-red">{error.message}</p>}
      <Panel>
        {rows.length === 0 ? (
          <p className="p-4 text-[15px] text-muted">ไม่พบผู้ใช้</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[52rem] text-[15px]">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-2.5 font-normal">ชื่อ / อีเมล</th>
                  <th className="px-2 py-2.5 font-normal">ประเภท</th>
                  <th className="px-2 py-2.5 font-normal">เทรนเนอร์ / ลูกค้า</th>
                  <th className="px-2 py-2.5 font-normal">แพ็กเกจ</th>
                  <th className="px-2 py-2.5 font-normal">สมัคร</th>
                  <th className="px-4 py-2.5 font-normal">เข้าใช้ล่าสุด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((u) => (
                  <tr key={u.id} className="hover:bg-surface-2">
                    <td className="px-4 py-2.5">
                      <Link href={`/admin/users/${u.id}`} className="flex items-center gap-3">
                        <Avatar name={u.full_name} size={32} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{u.full_name || "ไม่มีชื่อ"}</span>
                          <span className="block truncate text-sm text-muted">{u.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-2 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        <Badge tone={ROLE_BADGE[u.role]?.tone ?? "neutral"}>{ROLE_BADGE[u.role]?.t ?? u.role}</Badge>
                        {u.erased_at ? <Badge tone="neutral">ลบข้อมูลแล้ว</Badge> : u.suspended_at ? <Badge tone="red">ถูกระงับ</Badge> : u.role === "trainer" && !u.approved_at ? <Badge tone="yellow">รออนุมัติ</Badge> : null}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-sm">
                      {u.role === "trainer" ? `${u.client_count} คน` : u.role === "client" ? (u.trainer_name ?? <span className="text-yellow">ยังไม่มี</span>) : "-"}
                    </td>
                    <td className="px-2 py-2.5 text-sm">
                      {u.package_name ? (
                        <>
                          {u.package_name}
                          {u.period_end && <span className="block text-xs text-muted">ถึง {formatThaiDate(toLocalISODate(u.period_end), "short")}</span>}
                        </>
                      ) : u.role === "client" ? <span className="text-muted">ไม่มี</span> : "-"}
                    </td>
                    <td className="px-2 py-2.5 text-sm text-muted">{formatThaiDate(toLocalISODate(u.created_at), "short")}</td>
                    <td className="px-4 py-2.5 text-sm text-muted">{u.last_sign_in_at ? formatThaiDate(toLocalISODate(u.last_sign_in_at), "short") : "ยังไม่เคย"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {pages > 1 && (
        <nav aria-label="หน้า" className="flex items-center justify-center gap-3 text-sm">
          {page > 1 ? <Link href={href({ page: page - 1 })} className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-3 py-1.5"><ChevronLeft size={16} aria-hidden /> ก่อนหน้า</Link> : <span />}
          <span className="num text-muted">หน้า {page} / {pages}</span>
          {page < pages ? <Link href={href({ page: page + 1 })} className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-3 py-1.5">ถัดไป <ChevronRight size={16} aria-hidden /></Link> : <span />}
        </nav>
      )}
    </div>
  );
}
