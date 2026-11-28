import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatDateTime } from "@/lib/dates";
import { one } from "@/lib/one";
import { bankLine, describeChanges, type ProfileChanges } from "@/lib/coach";
import { loadCoachPage } from "@/lib/coach-data";
import { getPricing } from "@/lib/pricing-data";
import { mayOwnPrice, monthlyPrice, priceAskStillOk, priceFloor, sessionPrice, type PriceAsk } from "@/lib/pricing";
import { planPricesOf } from "@/lib/onsite-data";
import { onsiteNow, onsiteRows } from "@/lib/price-sheet";
import { loadRank, RANKS } from "@/lib/rank";
import { formatTHB } from "@/lib/format";
import { coachPrice, onlineAskStillOk, onlineCap, type OnlinePriceAsk } from "@/lib/coach-prices";
import type { Package } from "@/types/db";
import { adminDecideProfileRequest } from "@/actions/admin-coach";
import { adminDecideGymBank } from "@/actions/gyms";
import { AdminNotice } from "@/components/admin/notice";
import { DocLink } from "@/components/admin/doc-link";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "คำขอจากเทรนเนอร์และยิม" };

type Row = {
  id: string; trainer_id: string; kind: "profile" | "bank" | "price" | "online_price"; changes: ProfileChanges & Partial<PriceAsk> & Partial<Pick<OnlinePriceAsk, "prices">>; bank_code: string | null; account_last4: string | null; holder_name: string | null;
  bank_book_path: string | null; status: string; note: string | null; created_at: string; decided_at: string | null;
  trainer: { id: string; full_name: string; approved_at: string | null } | { id: string; full_name: string; approved_at: string | null }[] | null;
};
const COLS = "id, trainer_id, kind, changes, bank_code, account_last4, holder_name, bank_book_path, status, note, created_at, decided_at, trainer:profiles!coach_profile_requests_trainer_id_fkey(id, full_name, approved_at)";
const STATUS = { approved: ["green", "อนุมัติ"], rejected: ["red", "ไม่อนุมัติ"], withdrawn: ["neutral", "ยกเลิกเอง"] } as const;
const KIND = { profile: ["blue", "โปรไฟล์"], bank: ["yellow", "บัญชีรับเงิน"], price: ["green", "ขอปรับราคาเทรนที่ยิม"], online_price: ["green", "ขอปรับราคาเทรนออนไลน์"] } as const;

/**
 * Trainers' changes to their coach page and payout account, and their asks for a higher session price, wait here.
 * Nothing changes until approved; withdrawals keep going to the current account until a new one is approved; an
 * approved price becomes the trainer's special price for new sales, never below the standard price of their rank
 * (checked again on approval). Files open one at a time (audited).
 */
export default async function ProfileRequestsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const [pendingRes, doneRes] = await Promise.all([
    db.from("coach_profile_requests").select(COLS).eq("status", "pending").order("created_at").limit(100),
    db.from("coach_profile_requests").select(COLS).neq("status", "pending").order("decided_at", { ascending: false }).limit(20),
  ]);
  // an applicant's payout account is approved together with the application (หน้าผู้ใช้), not here
  const pending = ((pendingRes.data ?? []) as unknown as Row[]).filter((r) => one(r.trainer)?.approved_at);
  const decided = (doneRes.data ?? []) as unknown as Row[];
  const trainerIds = [...new Set(pending.map((r) => r.trainer_id))];
  const [pages, banksRes] = await Promise.all([
    Promise.all(trainerIds.map((t) => loadCoachPage(db, t))),
    trainerIds.length ? db.from("trainer_bank_accounts").select("trainer_id, bank_code, account_last4, holder_name, verified_at").in("trainer_id", trainerIds) : Promise.resolve({ data: [] }),
  ]);
  const pageOf = new Map(trainerIds.map((t, i) => [t, pages[i]]));
  // price asks: what clients pay now and the standard price of the trainer's rank
  const priceIds = [...new Set(pending.filter((r) => r.kind === "price").map((r) => r.trainer_id))];
  const [cfg, ranks, onsiteRes] = priceIds.length
    ? await Promise.all([
      getPricing(),
      Promise.all(priceIds.map((t) => loadRank(db, t, "onsite").then((s) => s.rank).catch(() => "bronze" as const))),
      db.from("onsite_profiles").select("*").in("trainer_id", priceIds), // * : own_monthly/admin_monthly only once that SQL is run
    ])
    : [null, [], { data: [] }];
  // online asks: the packages they name and what each coach's clients pay now
  const onlineAsks = pending.filter((r) => r.kind === "online_price");
  const askedIds = [...new Set(onlineAsks.flatMap((r) => (r.changes.prices ?? []).map((x) => x.package_id)))];
  const [askedPkgsRes, coachRowsRes] = onlineAsks.length
    ? await Promise.all([
      db.from("packages").select("*").in("id", askedIds.length ? askedIds : ["00000000-0000-0000-0000-000000000000"]),
      db.from("coach_package_prices").select("trainer_id, package_id, price_satang").in("trainer_id", onlineAsks.map((r) => r.trainer_id)),
    ])
    : [{ data: [] }, { data: [] }];
  const askedPkgs = (askedPkgsRes.data ?? []) as Package[];
  const coachRows = (coachRowsRes.data ?? []) as { trainer_id: string; package_id: string; price_satang: number }[];
  type Op = { trainer_id: string; own_rate: number | null; own_trial: number | null; admin_rate: number | null; admin_trial: number | null; own_monthly?: number | null; admin_monthly?: number | null };
  const planRows = await planPricesOf(priceIds);
  const priceOf = new Map(priceIds.map((t, i) => {
    const op = ((onsiteRes.data ?? []) as Op[]).find((o) => o.trainer_id === t);
    const rank = ranks[i];
    const own = op?.own_rate != null ? { rate: op.own_rate, trial: op.own_trial ?? 0 } : null;
    const special = op?.admin_rate != null ? { rate: op.admin_rate, trial: op.admin_trial ?? 0 } : null;
    const mayOwn = mayOwnPrice(cfg!, rank);
    // every row at the gym as the trainer sees it (README 6.37): the standard price and what clients pay now
    const sheet = onsiteRows(cfg!, rank, onsiteNow(cfg!, rank, op ?? null, planRows.get(t) ?? new Map(), mayOwn), false);
    return [t, { rank, sheet, now: sessionPrice(cfg!, rank, own, special), monthly: monthlyPrice(cfg!, rank, op?.own_monthly ?? null, op?.admin_monthly ?? null), floor: priceFloor(cfg!, rank) }];
  }));
  // gyms' new payout accounts (README 6.53); none before that SQL is run
  const gymReqRes = await db.from("gym_bank_requests").select("id, gym_id, bank_code, account_last4, holder_name, bank_book_path, created_at, gym:gyms(name)").eq("status", "pending").order("created_at").limit(50);
  type GymReq = { id: string; gym_id: string; bank_code: string; account_last4: string; holder_name: string; bank_book_path: string | null; created_at: string; gym: { name: string } | { name: string }[] | null };
  const gymReqs = (gymReqRes.error ? [] : gymReqRes.data ?? []) as unknown as GymReq[];
  const gymNow = gymReqs.length ? await db.from("gym_bank_accounts").select("gym_id, bank_code, account_last4, holder_name").in("gym_id", gymReqs.map((g) => g.gym_id)) : { data: [] };
  const gymBankOf = new Map(((gymNow.data ?? []) as { gym_id: string; bank_code: string; account_last4: string; holder_name: string }[]).map((b) => [b.gym_id, b]));
  const bankOf = new Map(((banksRes.data ?? []) as { trainer_id: string; bank_code: string; account_last4: string; holder_name: string; verified_at: string | null }[]).map((b) => [b.trainer_id, b]));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="คำขอจากเทรนเนอร์และยิม" description="เทรนเนอร์ขอแก้หน้าโค้ช (ชื่อ รูป ใบรับรอง ข้อความ) บัญชีรับเงิน หรือขอปรับราคาพร้อมหลักฐาน · ยิมขอเปลี่ยนบัญชีรับเงิน — เปลี่ยนจริงเมื่ออนุมัติเท่านั้น แอดมินอนุมัติหรือไม่อนุมัติได้ แต่แก้บัญชีเองไม่ได้ ราคาที่อนุมัติไม่ต่ำกว่าราคากลางของระดับ" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      {gymReqs.length > 0 && (
        <Panel>
          <PanelHeader title={`บัญชีรับเงินของยิม รอตรวจ (${gymReqs.length})`} />
          <ul className="divide-y divide-line">
            {gymReqs.map((g) => {
              const cur = gymBankOf.get(g.gym_id);
              return (
                <li key={g.id} className="flex flex-col gap-2 px-4 py-3">
                  <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{one(g.gym)?.name ?? "ยิม"}</span><Badge tone="yellow">บัญชีรับเงิน</Badge><span className="text-xs text-muted">{formatDateTime(g.created_at)}</span></p>
                  <p className="text-[15px]">ใหม่: <span className="font-medium">{bankLine(g)}</span></p>
                  <p className="text-sm text-muted">ตอนนี้: {cur ? bankLine(cur) : "ยังไม่มีบัญชีรับเงิน"}</p>
                  {g.bank_book_path ? <DocLink path={g.bank_book_path} kind="book">หน้าสมุดบัญชี</DocLink> : <p className="text-sm text-red">ไม่มีรูปสมุดบัญชี</p>}
                  <p className="text-xs text-muted">เทียบชื่อบัญชีกับชื่อยิม/นิติบุคคลหรือเจ้าของ และ 4 หลักท้ายกับหน้าสมุด · อนุมัติแล้วการถอนครั้งต่อไปเข้าบัญชีนี้</p>
                  <div className="flex flex-wrap items-end gap-2">
                    <form action={adminDecideGymBank}>
                      <input type="hidden" name="id" value={g.id} />
                      <input type="hidden" name="outcome" value="approved" />
                      <ConfirmButton message="อนุมัติบัญชีนี้เป็นบัญชีรับเงินของยิม? การถอนครั้งต่อไปเข้าบัญชีนี้" className="h-10 rounded-full bg-green px-4 text-sm font-semibold text-on-accent hover:brightness-110">อนุมัติ</ConfirmButton>
                    </form>
                    <form action={adminDecideGymBank} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={g.id} />
                      <input type="hidden" name="outcome" value="rejected" />
                      <Input name="note" required minLength={5} maxLength={300} placeholder="เหตุผล (เจ้าของยิมเห็น)" aria-label="เหตุผลที่ไม่อนุมัติ" className="w-64" />
                      <ConfirmButton message="ไม่อนุมัติ? เจ้าของยิมเห็นเหตุผล และบัญชีเดิมยังใช้ต่อ" className="h-10 rounded-full border border-red px-4 text-sm font-medium text-red hover:bg-red-soft">ไม่อนุมัติ</ConfirmButton>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel>
        <PanelHeader title={`รออนุมัติ (${pending.length})`} action={pending.some((r) => r.kind === "price" || r.kind === "online_price") ? <Badge tone="green">ขอปรับราคา {pending.filter((r) => r.kind === "price" || r.kind === "online_price").length}</Badge> : undefined} />
        {pending.length === 0 ? <p className="p-4 text-[15px] text-muted">ไม่มีคำขอค้าง</p> : (
          <ul className="divide-y divide-line">
            {pending.map((r) => {
              const t = one(r.trainer);
              const now = pageOf.get(r.trainer_id);
              const cur = bankOf.get(r.trainer_id);
              const lines = r.kind === "profile" && now ? describeChanges(now, r.changes) : [];
              const newCerts = r.kind === "profile" ? (r.changes.certs ?? []).filter((c) => c.path) : [];
              return (
                <li key={r.id} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/users/${r.trainer_id}`} className="text-[15px] font-semibold hover:underline">{t?.full_name ?? "เทรนเนอร์"}</Link>
                    <Badge tone={KIND[r.kind][0]}>{KIND[r.kind][1]}</Badge>
                    <span className="text-xs text-muted">ส่งเมื่อ {formatDateTime(r.created_at)}</span>
                    <Link href={`/coach/${r.trainer_id}`} target="_blank" className="text-sm font-medium text-brand-ink hover:underline">ดูหน้าโค้ชตอนนี้</Link>
                  </div>
                  {r.kind === "online_price" ? (() => {
                    const ask = { prices: r.changes.prices ?? [] };
                    const ok = onlineAskStillOk(askedPkgs, ask);
                    return (
                      <div className="flex flex-col gap-1.5 text-[15px]">
                        <AskTable rows={ask.prices.map((x) => {
                          const pk = askedPkgs.find((q) => q.id === x.package_id);
                          return { key: x.package_id, label: pk?.name ?? "แพ็กเกจที่ไม่มีแล้ว", standard: pk?.price_satang ?? null, current: pk ? coachPrice(pk, coachRows.find((c) => c.trainer_id === r.trainer_id && c.package_id === x.package_id)?.price_satang) : null, ask: x.price, cap: pk ? onlineCap(pk) : null };
                        })} />
                        {!ok && <p className="text-sm text-red">บางแพ็กต่ำกว่าราคากลางตอนนี้ เกินเพดาน หรือปิดขายแล้ว อนุมัติไม่ได้ ส่งกลับให้แก้</p>}
                        <p className="break-words whitespace-pre-line text-sm">เหตุผล: {r.changes.reason}</p>
                        {(r.changes.files?.length || r.changes.link) && (
                          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            {(r.changes.files ?? []).map((f) => <DocLink key={f.path} path={f.path} kind="evidence">{f.name}</DocLink>)}
                            {r.changes.link && <a href={r.changes.link} target="_blank" rel="noopener noreferrer nofollow" className="break-all font-medium text-brand-ink hover:underline">{r.changes.link}</a>}
                          </p>
                        )}
                        <p className="text-xs text-muted">อนุมัติ = ลูกค้าที่เลือกโค้ชคนนี้เห็นและจ่ายราคานี้ตั้งแต่การซื้อหรือต่ออายุครั้งถัดไป ที่จ่ายไปแล้วราคาเดิม · แพ็กที่ไม่ได้ขอคงเดิม</p>
                      </div>
                    );
                  })() : r.kind === "price" ? (() => {
                    const pr = priceOf.get(r.trainer_id);
                    const askMonthly = r.changes.monthly != null ? Number(r.changes.monthly) : null;
                    const plans = r.changes.plans ?? {};
                    const fields = r.changes.fields ?? ["rate", "trial", ...Object.keys(plans)];
                    const ok = pr && cfg ? priceAskStillOk(cfg, pr.rank, { rate: Number(r.changes.rate), trial: Number(r.changes.trial), monthly: askMonthly, plans, fields: r.changes.fields }) : false;
                    const askOf = (k: string) => (k === "rate" ? Number(r.changes.rate) : k === "trial" ? Number(r.changes.trial) : Number(plans[k]));
                    const nameOf = (k: string) => (k === "rate" ? "1 ครั้ง (ราคาต่อครั้ง)" : k === "trial" ? "ทดลองครั้งแรก" : k.startsWith("p") ? `แพ็ก ${k.slice(1)} ครั้ง` : `เหมา ${k.slice(1)} เดือน`);
                    return (
                      <div className="flex flex-col gap-1 text-[15px]">
                        {pr && <p className="text-sm text-muted">ระดับ {RANKS[pr.rank].label} · เรียงตามแพ็ก</p>}
                        <AskTable rows={fields.map((k) => {
                          const row = pr?.sheet.find((x) => x.key === k);
                          return { key: k, label: row?.label ?? nameOf(k), standard: row?.standard ?? null, current: row?.current ?? null, ask: askOf(k), cap: row?.cap ?? null };
                        })} />
                        {askMonthly != null && <p>ขอเหมาเดือน (ที่ยิม): <span className="num font-semibold">{formatTHB(askMonthly)}/เดือน</span></p>}
                        {askMonthly != null && pr && <p className="num text-sm text-muted">ตอนนี้ {formatTHB(pr.monthly.perMonth)}/เดือน · ราคากลาง {formatTHB(pr.floor.monthly)} · เพดาน {formatTHB(pr.floor.monthlyMax)}</p>}
                        {!ok && <p className="text-sm text-red">ต่ำกว่าราคากลางของระดับตอนนี้หรือเกินเพดาน อนุมัติไม่ได้ ส่งกลับให้แก้</p>}
                        <p className="break-words whitespace-pre-line text-sm">เหตุผล: {r.changes.reason}</p>
                        {(r.changes.files?.length || r.changes.link) && (
                          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            {(r.changes.files ?? []).map((f) => <DocLink key={f.path} path={f.path} kind="evidence">{f.name}</DocLink>)}
                            {r.changes.link && <a href={r.changes.link} target="_blank" rel="noopener noreferrer nofollow" className="break-all font-medium text-brand-ink hover:underline">{r.changes.link}</a>}
                          </p>
                        )}
                        <p className="text-xs text-muted">ลิงก์เป็นของเทรนเนอร์ เปิดในแท็บใหม่ · อนุมัติ = ลูกค้าที่เลือกเทรนเนอร์คนนี้เห็นราคานี้ราคาเดียว ใช้กับแพ็กที่ขายหลังจากนี้ แพ็กที่ขายไปแล้วราคาเดิม · แพ็กที่ไม่ได้ขอคงเดิม</p>
                      </div>
                    );
                  })() : r.kind === "bank" ? (
                    <div className="flex flex-col gap-1 text-[15px]">
                      <p>ใหม่: <span className="font-medium">{bankLine({ bank_code: r.bank_code!, account_last4: r.account_last4!, holder_name: r.holder_name! })}</span></p>
                      <p className="text-sm text-muted">ตอนนี้: {cur ? `${bankLine(cur)}${cur.verified_at ? " · ตรวจแล้ว" : ""}` : "ยังไม่มีบัญชีรับเงิน"}</p>
                      {r.bank_book_path ? <DocLink path={r.bank_book_path} kind="book">หน้าสมุดบัญชี</DocLink> : <p className="text-sm text-red">ไม่มีรูปสมุดบัญชี</p>}
                      <p className="text-xs text-muted">เทียบชื่อบัญชีกับชื่อตามบัตรที่ยืนยันไว้ และ 4 หลักท้ายกับหน้าสมุด · อนุมัติแล้วรูปสมุดถูกลบ</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <ul className="flex flex-col gap-1 text-[15px]">{lines.map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
                      {(r.changes.photo_path || newCerts.length > 0) && (
                        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                          {r.changes.photo_path && <DocLink path={r.changes.photo_path} kind="photo">รูปโปรไฟล์ใหม่</DocLink>}
                          {newCerts.map((c) => <DocLink key={c.path} path={c.path!} kind="cert">{c.name}</DocLink>)}
                        </p>
                      )}
                      <p className="text-xs text-muted">อนุมัติ = ตรวจไฟล์ใบรับรองใหม่แล้ว ใบนั้นขึ้น &quot;ตรวจแล้ว&quot; บนหน้าโค้ช</p>
                    </div>
                  )}
                  <div className="flex flex-wrap items-end gap-2">
                    <form action={adminDecideProfileRequest}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="outcome" value="approved" />
                      <ConfirmButton message={r.kind === "bank" ? "อนุมัติบัญชีนี้เป็นบัญชีรับเงิน? การถอนครั้งต่อไปเข้าบัญชีนี้" : r.kind === "price" ? `อนุมัติราคา ${formatTHB(Number(r.changes.rate))}/ครั้ง? เป็นราคาพิเศษของเทรนเนอร์คนนี้ ใช้กับแพ็กที่ขายหลังจากนี้` : r.kind === "online_price" ? "อนุมัติราคาเทรนออนไลน์ของโค้ชคนนี้? ลูกค้าของโค้ชจ่ายราคาใหม่ตั้งแต่การซื้อครั้งถัดไป" : "อนุมัติการแก้ไขนี้? หน้าโค้ชเปลี่ยนทันที"} className="h-10 rounded-full bg-green px-4 text-sm font-semibold text-on-accent hover:brightness-110">อนุมัติ</ConfirmButton>
                    </form>
                    <form action={adminDecideProfileRequest} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="outcome" value="rejected" />
                      <Input name="note" required maxLength={300} placeholder="เหตุผล (เทรนเนอร์เห็น)" aria-label="เหตุผลที่ไม่อนุมัติ" className="w-64" />
                      <ConfirmButton message="ไม่อนุมัติ? เทรนเนอร์เห็นเหตุผล และไฟล์ใหม่ในคำขอนี้จะถูกลบ" className="h-10 rounded-full border border-red px-4 text-sm font-medium text-red hover:bg-red-soft">ไม่อนุมัติ</ConfirmButton>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="ล่าสุดที่ตัดสินแล้ว" />
        {decided.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
          <ul className="divide-y divide-line">
            {decided.map((r) => {
              const [tone, label] = STATUS[r.status as keyof typeof STATUS] ?? ["neutral", r.status];
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[15px]">
                  <Link href={`/admin/users/${r.trainer_id}`} className="font-medium hover:underline">{one(r.trainer)?.full_name}</Link>
                  <span className="text-sm text-muted">{r.kind === "bank" ? `บัญชีรับเงิน ${r.bank_code ? bankLine({ bank_code: r.bank_code, account_last4: r.account_last4 ?? "", holder_name: r.holder_name ?? "" }) : ""}` : r.kind === "price" ? `ราคาที่ยิม ${formatTHB(Number(r.changes.rate))}/ครั้ง` : r.kind === "online_price" ? `ราคาออนไลน์ ${(r.changes.prices ?? []).length} แพ็ก` : "โปรไฟล์"}</span>
                  <Badge tone={tone}>{label}</Badge>
                  {r.note && <span className="text-sm text-muted">· {r.note}</span>}
                  <span className="ml-auto text-xs text-muted">{r.decided_at ? formatDateTime(r.decided_at) : ""}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/**
 * What was asked, one row per pack: the standard price, what clients pay now and the new price (by how much). A list
 * that stays readable on a phone (the new price on the right of each row), with column heads from the tablet up.
 */
function AskTable({ rows }: { rows: { key: string; label: string; standard: number | null; current: number | null; ask: number; cap: number | null }[] }) {
  return (
    <div className="overflow-hidden rounded-[10px] border border-line">
      <div className="hidden grid-cols-[minmax(0,1fr)_7rem_8rem_9rem] gap-2 bg-surface-2 px-3 py-2 text-xs font-medium text-muted sm:grid">
        <span>แพ็ก</span><span className="text-right">ราคากลาง</span><span className="text-right">ลูกค้าเห็นตอนนี้</span><span className="text-right">ขอใหม่</span>
      </div>
      <ul className="num divide-y divide-line text-sm">
        {rows.map((x) => {
          const low = x.standard != null && x.ask < x.standard, high = x.cap != null && x.ask > x.cap;
          const diff = x.current != null && x.current > 0 ? `${x.ask >= x.current ? "+" : ""}${Math.round((x.ask / x.current - 1) * 100)}% จากตอนนี้` : null;
          return (
            <li key={x.key} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_9rem] ${low || high ? "bg-red-soft" : ""}`}>
              <span className="font-medium">{x.label}
                <span className="block text-xs font-normal text-muted sm:hidden">ราคากลาง {x.standard != null ? formatTHB(x.standard) : "-"} · ตอนนี้ {x.current != null ? formatTHB(x.current) : "-"}</span>
                {x.standard == null && <span className="block text-xs font-normal text-muted">ระดับนี้ยังขายแพ็กนี้ไม่ได้</span>}
              </span>
              <span className="hidden text-right text-muted sm:block">{x.standard != null ? formatTHB(x.standard) : "-"}</span>
              <span className="hidden text-right sm:block">{x.current != null ? formatTHB(x.current) : "-"}</span>
              <span className="text-right"><span className="block text-[15px] font-semibold">{formatTHB(x.ask)}</span>
                <span className={`block text-xs ${low || high ? "text-red" : "text-muted"}`}>{low ? "ต่ำกว่าราคากลาง" : high ? `เกินเพดาน ${formatTHB(x.cap!)}` : diff}</span></span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
