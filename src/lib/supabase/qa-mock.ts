// DEMO BUILD ONLY (branch demo-6.63, never main) — never shipped. A fake Supabase client over seed fixtures so every page can render for screenshots
// without a live Supabase project. Who is signed in comes from the `qa_role` cookie.
import { legalBundle } from "@/lib/legal";

type Row = Record<string, unknown>;
const now = new Date();
const iso = (d: number) => new Date(now.getTime() + d * 86400000).toISOString();
const day = (d: number) => iso(d).slice(0, 10);

export const QA_USERS: Record<string, string> = { client: "c0000000-0000-4000-8000-000000000001", trainer: "t0000000-0000-4000-8000-000000000001", admin: "a0000000-0000-4000-8000-000000000001", gym: "g0000000-0000-4000-8000-000000000001", provider: "p0000000-0000-4000-8000-000000000001" };
const C = QA_USERS.client, T = QA_USERS.trainer, A = QA_USERS.admin, G = QA_USERS.gym, P = QA_USERS.provider;
const C2 = "c0000000-0000-4000-8000-000000000002", C3 = "c0000000-0000-4000-8000-000000000003";

const prof = (id: string, role: string, full_name: string, extra: Row = {}): Row => ({
  id, role, full_name, avatar_url: null, phone: "0812345678", invite_code: role === "trainer" ? "K7M2QX" : null, created_at: iso(-90),
  approved_at: role === "trainer" ? iso(-80) : null, suspended_at: null, erased_at: null, legal_accepted: legalBundle(role), email: `${role}@fitpao.test`, ...extra,
});
const profiles = [
  prof(C, "client", "มินท์ ศรีสุข"), prof(T, "trainer", "โค้ชต้น ธนากร"), prof(A, "admin", "แอดมิน ฟิตเป้า"),
  prof(G, "client", "สมชาย เจ้าของยิม"), prof(P, "client", "ปิยะดา กายภาพ"), prof(C2, "client", "ณัฐวุฒิ แก้วมณี"), prof(C3, "client", "กานต์ธิดา วงศ์ไทย"),
];
const P_ = (id: string) => profiles.find((p) => p.id === id)!;
const gym = { id: "a1a1a1a1-0000-4000-8000-00000000a001", name: "FitPao Gym อารีย์", area: "อารีย์", address: "ซอยอารีย์ 1 กรุงเทพฯ", lat: 13.78, lng: 100.54, open_hours: "06:00–22:00", amenities: ["ที่จอดรถ", "ล็อกเกอร์"], status: "active", partner: true, paused: false, trainer_policy: "fee", venue_fee_satang: 10000, logo_path: null, cover_path: null, about: "ยิมพาร์ทเนอร์" };

export const FIX: Record<string, Row[]> = {
  profiles,
  feature_switches: ["athlete", "onsite", "find", "gyms", "quests", "ads", "wellness_physio", "wellness_diet"].map((key) => ({ key, enabled: true })),
  coaching_relationships: [C, C2, C3].map((cid, i) => ({ id: `r${i + 1}`, trainer_id: T, client_id: cid, status: "active", created_at: iso(-60 + i), trainer: P_(T), client: P_(cid) })),
  gym_staff: [{ profile_id: G, role: "owner", gym }],
  gyms: [gym],
  wellness_providers: [{ id: "w1", kind: "physio", name: "คลินิกกายภาพ ฟิตเป้า", headline: "กายภาพบำบัดนักกีฬา", about: "", area: "อารีย์", address: "", maps_url: null, venues: ["clinic"], licence_no: "กภ.123", licence_expires: day(300), licence_verified_at: iso(-30), owner_id: P, fee_pct: 10, status: "listed", created_at: iso(-40), updated_at: iso(-2) }],
  packages: [
    { id: "pk1", name: "รายเดือน", months: 1, price_satang: 290000, description: "ลองเทรนกับโค้ช 1 เดือน", features: ["โปรแกรมฝึกรายสัปดาห์", "แผนอาหาร", "แชทกับโค้ช"], tier: "standard", active: true, sort: 1 },
    { id: "pk3", name: "3 เดือน", months: 3, price_satang: 790000, description: "ระยะที่เห็นผล", features: ["ทุกอย่างในรายเดือน", "สรุปรายเดือน"], tier: "standard", active: true, sort: 2 },
  ],
  messages: [{ id: "m1", relationship_id: "r1", sender_id: T, body: "วันนี้ squat ลองเพิ่ม 2.5 kg นะครับ", image_path: null, created_at: iso(-0.1), read_at: null }],
  form_checks: [{ id: "f1", client_id: C2, trainer_id: T, exercise: "Back Squat", status: "pending", created_at: iso(-1), video_path: "x" }],
  body_logs: [80, 79.6, 79.1, 78.8, 78.2, 77.9, 77.5].map((w, i) => ({ id: `b${i}`, client_id: C, log_date: day(-6 * 7 + i * 7), weight_kg: w, body_fat_pct: null, created_at: iso(-42 + i * 7) })),
  payments: [{ id: "pay1", client_id: C, amount_satang: 290000, status: "succeeded", created_at: iso(-3), paid_at: iso(-3), provider: "mock", subscription_id: null }],
};

function matchVal(v: unknown, want: unknown) {
  if (v === undefined) return false;
  return String(v) === String(want);
}

class Q implements PromiseLike<{ data: unknown; error: unknown; count: number | null }> {
  rows: Row[];
  head = false;
  one: "single" | "maybe" | null = null;
  write = false;
  constructor(table: string) {
    this.rows = (FIX[table] ?? []).map((r) => ({ ...r }));
  }
  select(_c?: string, o?: { head?: boolean }) { if (o?.head) this.head = true; return this; }
  eq(c: string, v: unknown) { if (!c.includes(".")) this.rows = this.rows.filter((r) => matchVal(r[c], v)); return this; }
  neq(c: string, v: unknown) { if (!c.includes(".")) this.rows = this.rows.filter((r) => !matchVal(r[c], v)); return this; }
  in(c: string, vs: unknown[]) { if (!c.includes(".")) this.rows = this.rows.filter((r) => (vs ?? []).some((v) => matchVal(r[c], v))); return this; }
  is(c: string, v: unknown) { if (!c.includes(".") && v === null) this.rows = this.rows.filter((r) => r[c] == null); return this; }
  single() { this.one = "single"; return this; }
  maybeSingle() { this.one = "maybe"; return this; }
  insert() { this.write = true; return this; }
  update() { this.write = true; return this; }
  upsert() { this.write = true; return this; }
  delete() { this.write = true; return this; }
  then<A = { data: unknown; error: unknown; count: number | null }, B = never>(ok?: ((v: { data: unknown; error: unknown; count: number | null }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    let out: { data: unknown; error: unknown; count: number | null };
    if (this.write) out = { data: null, error: null, count: null };
    else if (this.head) out = { data: null, error: null, count: this.rows.length };
    else if (this.one) out = this.rows[0] ? { data: this.rows[0], error: null, count: 1 } : { data: null, error: this.one === "single" ? { message: "not found", code: "PGRST116" } : null, count: 0 };
    else out = { data: this.rows, error: null, count: this.rows.length };
    return Promise.resolve(out).then(ok, bad);
  }
}
const chain = (q: Q): Q =>
  new Proxy(q, {
    get(t, k, r) {
      if (k in t) {
        const v = Reflect.get(t, k, r);
        return typeof v === "function" ? (...a: unknown[]) => { const res = v.apply(t, a); return res === t ? chain(t) : res; } : v;
      }
      // any other filter / modifier (gte, lt, order, limit, range, not, or, ilike, returns, abortSignal…): ignored
      return () => chain(t);
    },
  });

export function qaClient(uid: string | null) {
  const user = uid ? { id: uid, email: (FIX.profiles.find((p) => p.id === uid)?.email as string) ?? "qa@fitpao.test" } : null;
  return {
    from: (t: string) => chain(new Q(t)),
    rpc: () => chain(Object.assign(new Q("__none"), { one: "maybe" as const })),
    auth: {
      getClaims: async () => ({ data: uid ? { claims: { sub: uid } } : null, error: null }),
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => ({ data: { session: user ? { user } : null }, error: null }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({ data: {}, error: { message: "QA sandbox" } }),
      admin: { getUserById: async (id: string) => ({ data: { user: { id, email: `${id.slice(0, 4)}@fitpao.test` } }, error: null }), listUsers: async () => ({ data: { users: [] }, error: null }) },
    },
    storage: {
      from: () => ({
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
        createSignedUrl: async () => ({ data: null, error: null }),
        createSignedUrls: async () => ({ data: [], error: null }),
        createSignedUploadUrl: async () => ({ data: null, error: null }),
        list: async () => ({ data: [], error: null }),
        upload: async () => ({ data: null, error: null }),
        remove: async () => ({ data: null, error: null }),
        download: async () => ({ data: null, error: null }),
      }),
    },
    channel: () => { const c = { on: () => c, subscribe: () => c, unsubscribe: () => {}, send: async () => "ok" }; return c; },
    removeChannel: () => {},
  };
}
