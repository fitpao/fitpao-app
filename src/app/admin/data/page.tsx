import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { EDIT_STATUS, fieldOf, inputValue, SELF_FIELD, show, tableLabel, tableOf, TABLES, type FieldDef } from "@/lib/admin-data";
import { findRows, loadRow, pendingEdits, recentEdits, recentSelfEdits, stepUpUntil } from "@/lib/admin-data-data";
import { publicPic } from "@/lib/self-edit";
import { formatDateTime, formatTime } from "@/lib/dates";
import { adminDecideEdit, adminLockNow, adminRevertEdit, adminRevertSelfEdit, adminSaveEdit, adminStepUp, adminWithdrawEdit } from "@/actions/admin-data";
import { AdminNotice } from "@/components/admin/notice";
import { SubmitButton } from "@/components/ui/submit-button";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "แก้ข้อมูล" };

type SP = { tab?: string; t?: string; id?: string; q?: string; ok?: string; error?: string };
const TABS = [["edit", "แก้ข้อมูล"], ["pending", "รออนุมัติ"], ["history", "ประวัติ"], ["self", "ที่เทรนเนอร์/ยิมแก้เอง"]] as const;
const TONE: Record<string, "green" | "yellow" | "red" | "neutral" | "blue"> = { applied: "green", pending: "yellow", rejected: "red", withdrawn: "neutral", stale: "red", reverted: "blue" };

function Hidden({ tab, t, id }: { tab: string; t?: string; id?: string }) {
  return (
    <>
      <input type="hidden" name="tab" value={tab} />
      {t && <input type="hidden" name="t" value={t} />}
      {id && <input type="hidden" name="id" value={id} />}
    </>
  );
}

function FieldInput({ f, value, locked, two }: { f: FieldDef; value: unknown; locked: boolean; two: boolean }) {
  const name = `f_${f.k}`;
  const v = inputValue(f, value);
  const held = f.two && two;
  const hint = held ? "ต้องให้แอดมินอีกคนอนุมัติ" : f.type === "list" ? "คั่นด้วยจุลภาค" : f.type === "money" ? "บาท" : f.nullable ? "เว้นว่างได้" : undefined;
  const label = (
    <span className="flex items-center gap-1.5">
      {f.label}
      {held && <Badge tone="yellow">2 คน</Badge>}
    </span>
  );
  if (f.type === "long") return <Label hint={hint}>{label}<Textarea name={name} defaultValue={v} disabled={locked} maxLength={2000} /></Label>;
  if (f.type === "bool" || f.type === "select") {
    const opts = f.type === "bool" ? [["true", "ใช่"], ["false", "ไม่ใช่"]] : f.options ?? [];
    return (
      <Label hint={hint}>
        {label}
        <Select name={name} defaultValue={v} disabled={locked}>
          {f.type === "select" && f.nullable && <option value="">—</option>}
          {opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Label>
    );
  }
  const type = f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : f.type === "int" || f.type === "dec" || f.type === "money" ? "text" : f.k === "email" ? "email" : "text";
  const mode = f.type === "int" ? "numeric" : f.type === "dec" || f.type === "money" ? "decimal" : undefined;
  return <Label hint={hint}>{label}<Input name={name} type={type} inputMode={mode} defaultValue={v} disabled={locked} maxLength={f.type === "list" ? 600 : 300} /></Label>;
}

function Changes({ table, changes }: { table: string; changes: { col: string; before: unknown; after: unknown }[] }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {changes.map((c) => {
        const f = fieldOf(table, c.col);
        return (
          <li key={c.col} className="break-words">
            <span className="text-muted">{f?.label ?? c.col}:</span> <span className="line-through decoration-muted/60">{show(f, c.before)}</span> → <span className="font-medium">{show(f, c.after)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function SelfValue({ field, targetType, v }: { field: string; targetType: "coach" | "gym"; v: unknown }) {
  if ((field === "cover_path" || field === "logo_path") && typeof v === "string") {
    const url = publicPic(targetType === "gym" ? "gym-photos" : "coach-photos", v);
    // eslint-disable-next-line @next/next/no-img-element
    return url ? <img src={url} alt="" className="h-12 w-20 rounded-md border border-line object-cover" /> : <span>—</span>;
  }
  if (v == null || v === "") return <span>—</span>;
  return <span className="break-words">{Array.isArray(v) ? v.join(", ") : String(v)}</span>;
}

/**
 * แก้ข้อมูล (README 6.43): the admin fixes a record a support case touches. The password again first (10 minutes),
 * a reason every time, values before and after kept, any change can be put back, and money, a role, a payment's
 * state and the login e-mail wait for a second admin. What trainers and gyms changed themselves is here too.
 */
export default async function AdminDataPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { admin, db } = await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "edit";
  const t = tableOf(sp.t) ?? TABLES[0];
  const [until, pending, admins] = await Promise.all([
    stepUpUntil(db, admin.id),
    pendingEdits(db),
    Promise.resolve(db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").is("suspended_at", null)).then((r) => r.count ?? 1),
  ]);
  const locked = !until;
  // a second admin approves money, a role and the login e-mail only once there is one (the database decides the same)
  const two = admins >= 2;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แก้ข้อมูล" description={`แก้ข้อมูลผิดตามที่ลูกค้าหรือเทรนเนอร์แจ้ง ต้องใส่เหตุผลทุกครั้ง ระบบเก็บค่าเดิมไว้ให้ย้อนได้ · ${two ? "เรื่องเงิน บทบาท และอีเมลเข้าระบบ ต้องมีแอดมินอีกคนอนุมัติ" : "ตอนนี้มีแอดมินคนเดียว แก้ได้ทุกช่องและมีผลทันที เมื่อมีแอดมินคนที่สอง เรื่องเงิน บทบาท และอีเมลเข้าระบบ จะต้องให้อีกคนอนุมัติเอง"}`} />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel className="p-4">
        {locked ? (
          <form action={adminStepUp} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Hidden tab={tab} t={sp.t} id={sp.id} />
            <Label hint="ใส่รหัสผ่านของคุณอีกครั้ง แก้ได้ 10 นาที">
              ยืนยันตัวตนก่อนแก้
              <Input name="password" type="password" autoComplete="current-password" required className="sm:w-72" />
            </Label>
            <SubmitButton pendingText="กำลังตรวจ…">ยืนยันรหัสผ่าน</SubmitButton>
          </form>
        ) : (
          <form action={adminLockNow} className="flex flex-wrap items-center justify-between gap-3">
            <Hidden tab={tab} t={sp.t} id={sp.id} />
            <p className="text-[15px]"><Badge tone="green">เปิดแก้อยู่</Badge> <span className="ml-1">ถึง {formatTime(until.toISOString())} น.</span></p>
            <SubmitButton variant="secondary" size="sm" pendingText="กำลังล็อก…">ล็อกตอนนี้</SubmitButton>
          </form>
        )}
      </Panel>

      <nav aria-label="ส่วนของหน้า" className="flex flex-wrap gap-1.5">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/admin/data?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={`rounded-full border px-3 py-1 text-sm ${tab === k ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface text-muted"}`}>
            {l}{k === "pending" && pending.length ? ` (${pending.length})` : ""}
          </Link>
        ))}
      </nav>

      {tab === "edit" && <EditTab db={db} t={t} sp={sp} locked={locked} two={two} />}
      {tab === "pending" && (
        <Panel>
          <PanelHeader title={`รอแอดมินคนที่สองอนุมัติ (${pending.length})`} />
          {pending.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีรายการรอ</p> : (
            <ul className="divide-y divide-line">
              {pending.map((e) => (
                <li key={e.id} className="flex flex-col gap-2 px-4 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold">{e.title ?? tableLabel(e.table_name)}</span>
                    <Badge tone="yellow">{tableLabel(e.table_name)}</Badge>
                    <span className="text-xs text-muted">ขอโดย {e.byName} · {formatDateTime(e.at)}</span>
                  </div>
                  <Changes table={e.table_name} changes={e.changes} />
                  <p className="break-words text-sm">เหตุผล: {e.reason}</p>
                  {e.by_admin === admin.id && two ? (
                    <form action={adminWithdrawEdit} className="flex flex-wrap items-center gap-2">
                      <Hidden tab="pending" />
                      <input type="hidden" name="edit" value={e.id} />
                      <span className="text-sm text-muted">รอแอดมินคนอื่นอนุมัติ</span>
                      <SubmitButton variant="secondary" size="sm" pendingText="กำลังถอน…">ถอนคำขอ</SubmitButton>
                    </form>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <form action={adminDecideEdit}>
                        <Hidden tab="pending" />
                        <input type="hidden" name="edit" value={e.id} />
                        <input type="hidden" name="approve" value="1" />
                        <SubmitButton size="sm" disabled={locked} pendingText="กำลังอนุมัติ…">อนุมัติ</SubmitButton>
                      </form>
                      <form action={adminDecideEdit}>
                        <Hidden tab="pending" />
                        <input type="hidden" name="edit" value={e.id} />
                        <input type="hidden" name="approve" value="0" />
                        <SubmitButton variant="secondary" size="sm" disabled={locked} pendingText="กำลังบันทึก…">ไม่อนุมัติ</SubmitButton>
                      </form>
                      {locked && <span className="self-center text-sm text-muted">ยืนยันรหัสผ่านด้านบนก่อน</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      {tab === "history" && <HistoryTab db={db} locked={locked} />}
      {tab === "self" && <SelfTab db={db} locked={locked} />}
    </div>
  );
}

type Db = Awaited<ReturnType<typeof requireAdmin>>["db"];

async function EditTab({ db, t, sp, locked, two }: { db: Db; t: (typeof TABLES)[number]; sp: SP; locked: boolean; two: boolean }) {
  const q = (sp.q ?? "").slice(0, 60);
  const [rows, open] = await Promise.all([findRows(db, t, q), sp.id ? loadRow(db, t, sp.id) : Promise.resolve(null)]);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <Panel>
        <form method="get" action="/admin/data" className="flex flex-col gap-3 border-b border-line p-4">
          <input type="hidden" name="tab" value="edit" />
          <Label>
            ประเภทข้อมูล
            <Select name="t" defaultValue={t.key}>
              {TABLES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </Select>
          </Label>
          <div className="flex gap-2">
            <Input name="q" defaultValue={q} placeholder={t.person ? "ชื่อคน หรือรหัส (ID)" : "ชื่อยิม หรือรหัส (ID)"} aria-label="ค้นหา" />
            <SubmitButton variant="secondary" pendingText="กำลังค้น…">ค้นหา</SubmitButton>
          </div>
        </form>
        {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">{q ? "ไม่พบ" : "ไม่มีข้อมูล"}</p> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/data?tab=edit&t=${t.key}&id=${r.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`flex flex-col gap-0.5 px-4 py-3 hover:bg-surface-2 ${sp.id === r.id ? "bg-brand-soft" : ""}`}>
                  <span className="text-[15px] font-medium">{r.title}</span>
                  {r.sub && <span className="truncate text-sm text-muted">{r.sub}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        {!open ? <p className="p-4 text-[15px] text-muted">{sp.id ? "ไม่พบรายการนี้" : "เลือกรายการทางซ้ายเพื่อแก้"}</p> : (
          <form action={adminSaveEdit} className="flex flex-col gap-4 p-4">
            <Hidden tab="edit" t={t.key} id={sp.id} />
            <div>
              <p className="text-[17px] font-semibold">{open.title}</p>
              <p className="text-xs text-muted">{t.label} · {sp.id}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {t.fields.map((f) => (
                <div key={f.k} className={f.type === "long" ? "sm:col-span-2" : ""}>
                  <FieldInput f={f} value={open.row[f.k]} locked={locked} two={two} />
                </div>
              ))}
            </div>
            <Label hint="อย่างน้อย 10 ตัวอักษร เช่น เลขเคส หรือสิ่งที่ลูกค้าแจ้ง">
              เหตุผล
              <Textarea name="reason" required minLength={10} maxLength={300} disabled={locked} />
            </Label>
            <p className="text-xs text-muted">บันทึกเฉพาะช่องที่เปลี่ยน · {two ? "ช่องที่มีป้าย 2 คน จะรอแอดมินอีกคนอนุมัติก่อนมีผล" : "มีผลทันทีทุกช่อง (มีแอดมินคนเดียว) ย้อนได้ที่แท็บ ประวัติ"}</p>
            <SubmitButton disabled={locked} pendingText="กำลังบันทึก…">{locked ? "ยืนยันรหัสผ่านด้านบนก่อน" : "บันทึก"}</SubmitButton>
          </form>
        )}
      </Panel>
    </div>
  );
}

async function HistoryTab({ db, locked }: { db: Db; locked: boolean }) {
  const edits = await recentEdits(db);
  return (
    <Panel>
      <PanelHeader title="ประวัติการแก้ (50 รายการล่าสุด)" />
      {edits.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
        <ul className="divide-y divide-line">
          {edits.map((e) => (
            <li key={e.id} className="flex flex-col gap-2 px-4 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold">{e.title ?? tableLabel(e.table_name)}</span>
                <Badge tone={TONE[e.status] ?? "neutral"}>{EDIT_STATUS[e.status] ?? e.status}</Badge>
                {e.revert_of && <Badge tone="blue">ย้อนค่า</Badge>}
                <span className="text-xs text-muted">{e.byName}{e.decidedName ? ` · อนุมัติโดย ${e.decidedName}` : ""} · {formatDateTime(e.at)}</span>
              </div>
              <Changes table={e.table_name} changes={e.changes} />
              <p className="break-words text-sm text-muted">เหตุผล: {e.reason}</p>
              {e.status === "applied" && (
                <form action={adminRevertEdit} className="flex flex-col gap-2 sm:flex-row">
                  <Hidden tab="history" />
                  <input type="hidden" name="edit" value={e.id} />
                  <Input name="reason" required minLength={10} maxLength={300} placeholder="เหตุผลที่ย้อน (อย่างน้อย 10 ตัวอักษร)" aria-label="เหตุผลที่ย้อน" disabled={locked} />
                  <SubmitButton variant="secondary" size="sm" disabled={locked} pendingText="กำลังย้อน…">ย้อนค่าเดิม</SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

async function SelfTab({ db, locked }: { db: Db; locked: boolean }) {
  const rows = await recentSelfEdits(db);
  return (
    <Panel>
      <PanelHeader title="ที่เทรนเนอร์และยิมแก้เอง (มีผลทันที)" />
      <p className="px-4 pb-2 text-sm text-muted">รูปปก คำโปรย แนะนำตัว ประสบการณ์ ความเชี่ยวชาญ และข้อมูลยิม มีผลทันทีโดยไม่ต้องรออนุมัติ ถ้าผิดกฎ (เช่น ใส่เบอร์โทร รูปไม่เหมาะสม) ย้อนได้ที่นี่ · ชื่อ รูปหน้า และใบรับรอง ยังต้องอนุมัติที่หน้า คำขอจากเทรนเนอร์</p>
      {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 px-4 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={r.target_type === "coach" ? `/admin/users/${r.target_id}` : `/admin/gyms`} className="text-[15px] font-semibold hover:underline">{r.targetName}</Link>
                <Badge tone={r.target_type === "gym" ? "blue" : "neutral"}>{r.target_type === "gym" ? "ยิม" : "เทรนเนอร์"}</Badge>
                <Badge tone="yellow">{SELF_FIELD[r.field] ?? r.field}</Badge>
                {r.reverted_at && <Badge tone="blue">ย้อนแล้ว</Badge>}
                <span className="text-xs text-muted">{r.byName} · {formatDateTime(r.at)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">เดิม</span> <SelfValue field={r.field} targetType={r.target_type} v={r.before} />
                <span className="text-muted">→ ใหม่</span> <SelfValue field={r.field} targetType={r.target_type} v={r.after} />
              </div>
              {r.reverted_at ? <p className="text-sm text-muted">ย้อนเมื่อ {formatDateTime(r.reverted_at)}{r.revert_reason ? ` · ${r.revert_reason}` : ""}</p> : (
                <form action={adminRevertSelfEdit} className="flex flex-col gap-2 sm:flex-row">
                  <Hidden tab="self" />
                  <input type="hidden" name="self" value={r.id} />
                  <Input name="reason" required minLength={10} maxLength={300} placeholder="เหตุผลที่ย้อน (อย่างน้อย 10 ตัวอักษร)" aria-label="เหตุผลที่ย้อน" disabled={locked} />
                  <SubmitButton variant="secondary" size="sm" disabled={locked} pendingText="กำลังย้อน…">ย้อนค่าเดิม</SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
