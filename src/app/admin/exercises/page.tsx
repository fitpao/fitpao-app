import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { adminExercise } from "@/actions/admin-exercises";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "คลังท่าฝึก" };
const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null;
const STATUS = { new: { t: "ใหม่ รอตรวจ", tone: "yellow" }, ok: { t: "ตรวจแล้ว", tone: "green" }, hidden: { t: "ซ่อน", tone: "neutral" } } as const;

/** the exercises trainers added to the shared library: confirm, rename, merge duplicates, hide */
export default async function ExercisesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const [{ data, error }, { count: builtins }] = await Promise.all([
    // merged_into is resolved below: a self-embed (exercise_library → exercise_library) makes PostgREST reject the query
    db.from("exercise_library").select("id, name, status, uses, created_at, merged_into, by:profiles!exercise_library_added_by_fkey(full_name)")
      .neq("status", "builtin").order("created_at", { ascending: false }).limit(500),
    db.from("exercise_library").select("id", { count: "exact", head: true }).eq("status", "builtin"),
  ]);
  const all = ((await db.from("exercise_library").select("id, name, status").order("name").limit(5000)).data ?? []) as { id: string; name: string; status: string }[];
  const nameOf = new Map(all.map((r) => [r.id, r.name]));
  const rows = ((data ?? []) as unknown as { id: string; name: string; status: "new" | "ok" | "hidden"; uses: number; created_at: string; merged_into: string | null; by: unknown }[])
    .map((r) => ({ ...r, into: r.merged_into && nameOf.has(r.merged_into) ? { name: nameOf.get(r.merged_into)! } : null }))
    .sort((a, b) => (a.status === "new" ? 0 : 1) - (b.status === "new" ? 0 : 1));
  const names = all.filter((r) => r.status !== "hidden").map((r) => r.name);
  // only a missing table means the migration wasn't run; anything else is shown as it is
  const missing = !!error && (error.code === "42P01" || error.code === "PGRST205");
  const form = (id: string, action: string, children: React.ReactNode, cls = "") => (
    <form action={adminExercise} className={cls}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={action} />{children}</form>
  );
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="คลังท่าฝึก" description="ท่าที่เทรนเนอร์พิมพ์เพิ่มตอนจัดโปรแกรม ทุกคนเลือกใช้ได้ทันที ตรวจชื่อ แก้ชื่อ รวมท่าที่ซ้ำ หรือซ่อน โปรแกรมที่บันทึกไปแล้วยังใช้ชื่อเดิม" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {missing && <p className="rounded-md bg-yellow-soft px-4 py-3 text-sm">ยังไม่ได้รัน migration 20261127000000_exercise_library.sql (ตอนนี้ใช้รายการท่าที่มากับระบบ)</p>}
      {error && !missing && <p role="alert" className="rounded-md bg-red-soft px-4 py-3 text-sm text-red">โหลดรายการท่าไม่สำเร็จ: {error.message}</p>}
      <div className="grid grid-cols-3 gap-3">
        {([["ท่าที่มากับระบบ", builtins ?? 0], ["เทรนเนอร์เพิ่ม", rows.filter((r) => r.status !== "hidden").length], ["รอตรวจ", rows.filter((r) => r.status === "new").length]] as const).map(([k, v]) => (
          <Panel key={k} className="p-4"><p className="text-sm text-muted">{k}</p><p className="num text-2xl font-bold">{v}</p></Panel>
        ))}
      </div>
      <Panel>
        <PanelHeader title="ท่าที่เทรนเนอร์เพิ่ม" />
        {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-[15px]">{r.name}</b>
                  <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].t}</Badge>
                  {one(r.into as { name: string } | null) && <span className="text-muted">รวมเข้ากับ {one(r.into as { name: string } | null)!.name}</span>}
                </div>
                <p className="text-muted">เพิ่มโดย {one(r.by as { full_name: string } | null)?.full_name ?? "-"} · {formatDateTime(r.created_at)} · ใช้แล้ว {r.uses} ครั้ง</p>
                <div className="flex flex-wrap items-start gap-2">
                  {r.status === "new" && form(r.id, "ok", <SubmitButton size="sm">ชื่อถูกต้อง</SubmitButton>)}
                  {r.status === "hidden" && form(r.id, "reopen", <SubmitButton size="sm" variant="secondary">เปิดกลับ</SubmitButton>)}
                  {r.status !== "hidden" && form(r.id, "hide", <SubmitButton size="sm" variant="ghost">ซ่อน</SubmitButton>)}
                  <details className="w-full">
                    <summary className="cursor-pointer text-brand-ink">แก้ชื่อ หรือรวมกับท่าที่ซ้ำ</summary>
                    <div className="mt-2 flex flex-col gap-2">
                      {form(r.id, "rename", <><Input name="name" defaultValue={r.name} required minLength={2} maxLength={60} aria-label="ชื่อใหม่" className="h-9 min-w-0 flex-1 basis-48" /><SubmitButton size="sm" variant="secondary">แก้ชื่อ</SubmitButton></>, "flex flex-wrap gap-2")}
                      {r.status !== "hidden" && form(r.id, "merge", <><Select name="into" required defaultValue="" aria-label="รวมเข้ากับท่า" className="h-9 min-w-0 flex-1 basis-48"><option value="" disabled>เลือกท่าที่ซ้ำกัน…</option>{names.filter((n) => n !== r.name).map((n) => <option key={n}>{n}</option>)}</Select><SubmitButton size="sm" variant="secondary">รวม</SubmitButton></>, "flex flex-wrap gap-2")}
                    </div>
                  </details>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line px-4 py-2 text-xs text-muted">ระบบจับชื่อที่เขียนต่างกันนิดหน่อยให้อัตโนมัติ (ตัวเล็กใหญ่ เว้นวรรค ขีด) เช่น “lat pull-down” = Lat Pulldown · ไม่รับลิงก์ เบอร์โทร อีเมล · เทรนเนอร์เพิ่มได้วันละไม่เกิน 100 ท่า</p>
      </Panel>
    </div>
  );
}
