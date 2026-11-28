import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readCols, type Row, type TableDef } from "@/lib/admin-data";

type DB = ReturnType<typeof createAdminClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** until when this admin may edit (typed their password again), or null */
export async function stepUpUntil(db: DB, adminId: string): Promise<Date | null> {
  const { data } = await db.from("admin_stepups").select("until").eq("admin_id", adminId).maybeSingle();
  const until = data?.until ? new Date(data.until as string) : null;
  return until && until.getTime() > Date.now() ? until : null;
}

const namesOf = async (db: DB, ids: string[]) => {
  const out = new Map<string, string>();
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return out;
  const { data } = await db.from("profiles").select("id, full_name").in("id", uniq);
  for (const p of data ?? []) out.set(p.id as string, p.full_name as string);
  return out;
};

export interface FoundRow { id: string; title: string; sub: string }

/** rows of one table matching a person's name (or a gym's name, or an id), newest first where the table has a date */
export async function findRows(db: DB, t: TableDef, q: string): Promise<FoundRow[]> {
  const cols = readCols(t).join(", ");
  const term = q.trim().slice(0, 60);
  let query = db.from(t.key).select(cols).limit(30);
  if (t.extra.includes("created_at")) query = query.order("created_at", { ascending: false });
  if (t.extra.includes("requested_at")) query = query.order("requested_at", { ascending: false });
  if (term) {
    if (UUID.test(term)) query = query.or(`${t.id}.eq.${term}${t.person && t.person !== t.id ? `,${t.person}.eq.${term}` : ""}`);
    else if (!t.person) query = query.ilike("name", `%${term.replace(/[%_,()]/g, "")}%`);
    else {
      const { data: people } = await db.from("profiles").select("id").ilike("full_name", `%${term.replace(/[%_,()]/g, "")}%`).limit(50);
      const ids = (people ?? []).map((p) => p.id as string);
      if (!ids.length) return [];
      query = query.in(t.person, ids);
    }
  }
  const { data } = await query;
  const rows = (data ?? []) as unknown as Row[];
  const names = t.person ? await namesOf(db, rows.map((r) => r[t.person!] as string)) : new Map<string, string>();
  return rows.map((r) => ({
    id: String(r[t.id]),
    title: t.person ? names.get(r[t.person] as string) ?? "ไม่ทราบชื่อ" : String(r.name ?? ""),
    sub: t.sub(r),
  }));
}

/** one row as the form shows it (a user's login e-mail is read from Auth) */
export async function loadRow(db: DB, t: TableDef, id: string): Promise<{ row: Row; title: string } | null> {
  if (!UUID.test(id)) return null;
  const { data } = await db.from(t.key).select(readCols(t).join(", ")).eq(t.id, id).maybeSingle();
  if (!data) return null;
  const row = data as unknown as Row;
  if (t.key === "profiles") {
    const { data: u } = await db.auth.admin.getUserById(id);
    row.email = u?.user?.email ?? null;
  }
  const title = t.person ? (await namesOf(db, [row[t.person] as string])).get(row[t.person] as string) ?? "ไม่ทราบชื่อ" : String(row.name ?? "");
  return { row, title };
}

export interface EditRow {
  id: string; at: string; by_admin: string; table_name: string; row_id: string; title: string | null;
  changes: { col: string; before: unknown; after: unknown }[]; reason: string; sensitive: boolean; status: string;
  decided_by: string | null; decided_at: string | null; revert_of: string | null;
  byName: string; decidedName: string | null;
}
const EDIT_COLS = "id, at, by_admin, table_name, row_id, title, changes, reason, sensitive, status, decided_by, decided_at, revert_of";

async function withNames(db: DB, rows: Omit<EditRow, "byName" | "decidedName">[]): Promise<EditRow[]> {
  const names = await namesOf(db, rows.flatMap((r) => [r.by_admin, r.decided_by ?? ""]));
  return rows.map((r) => ({ ...r, byName: names.get(r.by_admin) ?? "แอดมิน", decidedName: r.decided_by ? names.get(r.decided_by) ?? "แอดมิน" : null }));
}

export async function pendingEdits(db: DB): Promise<EditRow[]> {
  const { data } = await db.from("admin_data_edits").select(EDIT_COLS).eq("status", "pending").order("at").limit(100);
  return withNames(db, (data ?? []) as unknown as EditRow[]);
}

export async function recentEdits(db: DB, limit = 50): Promise<EditRow[]> {
  const { data } = await db.from("admin_data_edits").select(EDIT_COLS).neq("status", "pending").order("at", { ascending: false }).limit(limit);
  return withNames(db, (data ?? []) as unknown as EditRow[]);
}

export interface SelfEditRow {
  id: string; at: string; by_user: string; target_type: "coach" | "gym"; target_id: string; field: string;
  before: unknown; after: unknown; reverted_at: string | null; revert_reason: string | null;
  byName: string; targetName: string;
}

/** what trainers and gyms changed themselves lately (live at once; the team can put each back) */
export async function recentSelfEdits(db: DB, limit = 50): Promise<SelfEditRow[]> {
  const { data } = await db.from("self_edits").select("id, at, by_user, target_type, target_id, field, before, after, reverted_at, revert_reason").order("at", { ascending: false }).limit(limit);
  const rows = (data ?? []) as unknown as Omit<SelfEditRow, "byName" | "targetName">[];
  const gymIds = [...new Set(rows.filter((r) => r.target_type === "gym").map((r) => r.target_id))];
  const [names, gyms] = await Promise.all([
    namesOf(db, rows.flatMap((r) => [r.by_user, r.target_type === "coach" ? r.target_id : ""])),
    gymIds.length ? db.from("gyms").select("id, name").in("id", gymIds).then((r) => new Map((r.data ?? []).map((g) => [g.id as string, g.name as string]))) : Promise.resolve(new Map<string, string>()),
  ]);
  return rows.map((r) => ({ ...r, byName: names.get(r.by_user) ?? "ผู้ใช้", targetName: (r.target_type === "gym" ? gyms.get(r.target_id) : names.get(r.target_id)) ?? "—" }));
}

