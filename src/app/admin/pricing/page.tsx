import Link from "next/link";
import { CalendarClock, Info, Medal } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { addDays, formatThaiDate, todayISO } from "@/lib/dates";
import { formatTHB } from "@/lib/format";
import { one } from "@/lib/one";
import { getSwitches } from "@/lib/switches";
import { CHANNEL_NAME, effectivePricing, MAX_PACK_OPTIONS, MONTHLY_MAX_MONTHS, MONTHLY_MAX_PLANS, PACK_MAX_SESSIONS, NOTICE_DAYS, parsePricing, planPrice, PRICING_MISSING, PRICING_RANKS, type Channel, type PricingCfg } from "@/lib/pricing";
import { RANKS } from "@/lib/rank";
import { adminCancelPendingFees, adminSaveFees, adminSaveGymLimits, adminSaveMonthlyPricing, adminSaveSessionPricing } from "@/actions/pricing";
import { adminClearTerms } from "@/actions/admin";
import { AdminNotice } from "@/components/admin/notice";
import { MonthlyRows, PackRows } from "@/components/admin/plan-rows";
import { Input, Label, Select } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ราคาและค่าธรรมเนียม" };

type Tab = "online" | "onsite" | "gym";
const TABS: { key: Tab; label: string }[] = [
  { key: "online", label: "ออนไลน์" },
  { key: "onsite", label: "เทรนที่ยิม" },
  { key: "gym", label: "ยิม" },
];
const baht = (satang: number) => satang / 100;

interface TermsRow { trainer_id: string; fee_pct: number | null; hold_days: number | null; rank: string | null; rank_mode: string; until: string | null; note: string | null; trainer: { full_name: string } | { full_name: string }[] | null }

export default async function AdminPricingPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string }> }) {
  // admins only: requireAdmin() redirects everyone else (role is read from profiles on the server)
  const { db } = await requireAdmin();
  const sp = await searchParams;
  const tab: Tab = sp.tab === "onsite" || sp.tab === "gym" ? sp.tab : "online";
  const today = todayISO();
  const [row, termsRes, sw] = await Promise.all([
    db.from("platform_pricing").select("config, updated_at, by:profiles!platform_pricing_updated_by_fkey(full_name)").eq("id", 1).maybeSingle(),
    db.from("trainer_terms").select("trainer_id, fee_pct, hold_days, rank, rank_mode, until, note, trainer:profiles!trainer_terms_trainer_id_fkey(full_name)").order("updated_at", { ascending: false }),
    getSwitches(),
  ]);
  const missing = !!row.error || !row.data;
  const cfg = effectivePricing(parsePricing(row.data?.config ?? {}), today);
  const by = one((row.data?.by ?? null) as { full_name: string } | { full_name: string }[] | null)?.full_name;
  const live: Record<Tab, boolean> = { online: true, onsite: sw.onsite, gym: sw.gyms };
  const terms = (termsRes.data ?? []) as TermsRow[];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="ราคาและค่าธรรมเนียม"
        description="ค่าธรรมเนียมแพลตฟอร์มและวันรอถอนตามระดับโค้ช ราคากลางของเทรนที่ยิม และช่วงราคาของยิม ทุกการเปลี่ยนถูกบันทึกในบันทึกการใช้งาน รายการที่ลูกค้าจ่ายแล้วใช้ค่าเดิมเสมอ"
      />
      <AdminNotice ok={sp.ok} error={sp.error} />
      <Link href="/admin/trainer-v2" className="self-start text-sm font-medium text-brand-ink underline-offset-4 hover:underline">ดูข้อเสนอสมาชิกเทรนเนอร์ V2 (ยังไม่เปิด) →</Link>
      {missing && <p role="alert" className="rounded-[10px] bg-yellow-soft px-4 py-2.5 text-[15px]">{PRICING_MISSING}</p>}
      {row.data?.updated_at && by && <p className="-mt-2 text-xs text-muted">แก้ล่าสุด {formatThaiDate(row.data.updated_at.slice(0, 10), "full")} โดย {by}</p>}

      <nav aria-label="หมวดราคา" className="flex gap-1 overflow-x-auto rounded-[12px] bg-surface-2 p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/pricing?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={`flex-1 rounded-[9px] px-3 py-2 text-center text-[15px] whitespace-nowrap ${tab === t.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {cfg.next && <Pending cfg={cfg} tab={tab} />}

      {tab !== "gym" && <FeeForm cfg={cfg} ch={tab} live={live[tab]} today={today} disabled={missing} />}
      {tab === "online" && <SpecialTerms terms={terms} />}
      {tab === "onsite" && <SessionForm cfg={cfg} disabled={missing} live={live.onsite} />}
      {tab === "onsite" && <MonthlyForm cfg={cfg} disabled={missing} />}
      {tab === "gym" && <GymForms cfg={cfg} live={live.gym} today={today} disabled={missing} />}

      <p className="flex items-start gap-2 text-xs text-muted">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
        ค่าธรรมเนียมที่ขึ้นต้องแจ้งเทรนเนอร์ล่วงหน้า {NOTICE_DAYS} วันตามสัญญาเทรนเนอร์ ระบบจึงให้ตั้งเป็นวันที่มีผลล่วงหน้า และแสดงประกาศในหน้าระดับโค้ชและในสัญญาเอง
        ค่าที่ลดลงมีผลวันนี้ได้ ระยะเวลาแจ้งและเงื่อนไขของยิมควรให้ทนายตรวจก่อนเปิดใช้จริง
      </p>
    </div>
  );
}

function LiveBadge({ live, what }: { live: boolean; what: string }) {
  return live ? <Badge tone="green">ใช้อยู่</Badge> : <Badge tone="neutral">ยังไม่เปิด{what} · ตั้งไว้ก่อนได้</Badge>;
}

function Pending({ cfg, tab }: { cfg: PricingCfg; tab: Tab }) {
  const n = cfg.next!;
  const lines: string[] = [];
  for (const ch of ["online", "onsite"] as Channel[])
    for (const r of PRICING_RANKS) {
      if (n.fee[ch][r] !== cfg.fee[ch][r]) lines.push(`${CHANNEL_NAME[ch]} ${RANKS[r].label} ${cfg.fee[ch][r]}% → ${n.fee[ch][r]}%`);
      if (n.hold[ch][r] !== cfg.hold[ch][r]) lines.push(`${CHANNEL_NAME[ch]} ${RANKS[r].label} รอถอน ${cfg.hold[ch][r]} → ${n.hold[ch][r]} วัน`);
    }
  if (n.gymFeePct !== cfg.gym.feePct) lines.push(`ยิม ${cfg.gym.feePct}% → ${n.gymFeePct}%`);
  if (n.gymHoldDays !== cfg.gym.holdDays) lines.push(`ยิม รอถอน ${cfg.gym.holdDays} → ${n.gymHoldDays} วัน`);
  return (
    <Panel className="flex flex-wrap items-start gap-3 border-yellow p-4">
      <CalendarClock size={20} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 text-[15px]">
        <p className="font-semibold">รอมีผลวันที่ {formatThaiDate(n.from, "full")}</p>
        <p className="num mt-0.5 text-sm text-muted">{lines.join(" · ") || "ค่าเท่าเดิม"}</p>
      </div>
      <form action={adminCancelPendingFees}>
        <input type="hidden" name="tab" value={tab} />
        <ConfirmButton message="ยกเลิกการเปลี่ยนที่รอมีผล? ทุกคนใช้ค่าปัจจุบันต่อไป" className={buttonClass("secondary", "sm")}>ยกเลิกการเปลี่ยนนี้</ConfirmButton>
      </form>
    </Panel>
  );
}

function FeeForm({ cfg, ch, live, today, disabled }: { cfg: PricingCfg; ch: Channel; live: boolean; today: string; disabled: boolean }) {
  // the form shows what will apply: the pending values when a change is waiting
  const shown = cfg.next ?? cfg;
  return (
    <Panel>
      <PanelHeader title={`ค่าธรรมเนียมและวันรอถอน · ${CHANNEL_NAME[ch]}`} action={<LiveBadge live={live} what="เทรนที่ยิม" />} />
      <form action={adminSaveFees} className="flex flex-col gap-4 p-4">
        <input type="hidden" name="part" value={ch} />
        <p className="text-sm text-muted">
          {ch === "online"
            ? "หักจากค่าแพ็กเกจโค้ชออนไลน์ที่ลูกค้าจ่ายผ่านแอป ตามระดับโค้ช ณ เวลาที่ลูกค้าจ่าย"
            : "หักจากค่าแพ็กเซสชันเทรนที่ยิม (ไม่รวมค่าเข้ายิมที่เป็นของยิม) วันรอถอนนับจากวันที่ลูกค้าจ่าย ไม่ต้องรอเทรนครบ"}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 pr-3 font-medium">ระดับ</th>
                <th className="py-1.5 pr-3 font-medium">ค่าธรรมเนียม (%)</th>
                <th className="py-1.5 font-medium">วันรอถอน</th>
              </tr>
            </thead>
            <tbody>
              {PRICING_RANKS.map((r) => (
                <tr key={r} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-semibold whitespace-nowrap" style={{ color: RANKS[r].color }}>
                    <Medal size={16} className="mr-1.5 inline" aria-hidden />{RANKS[r].label}
                  </th>
                  <td className="py-2 pr-3">
                    <Input name={`fee_${r}`} type="number" inputMode="decimal" min={0} max={50} step={0.5} defaultValue={shown.fee[ch][r]} required className="num w-20" aria-label={`ค่าธรรมเนียม ${RANKS[r].label}`} />
                    {cfg.next && cfg.next.fee[ch][r] !== cfg.fee[ch][r] && <span className="num mt-0.5 block text-xs text-muted">ตอนนี้ {cfg.fee[ch][r]}%</span>}
                  </td>
                  <td className="py-2">
                    <Input name={`hold_${r}`} type="number" inputMode="numeric" min={0} max={30} defaultValue={shown.hold[ch][r]} required className="num w-16" aria-label={`วันรอถอน ${RANKS[r].label}`} />
                    {cfg.next && cfg.next.hold[ch][r] !== cfg.hold[ch][r] && <span className="num mt-0.5 block text-xs text-muted">ตอนนี้ {cfg.hold[ch][r]} วัน</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FromField live={live} today={today} cfg={cfg} />
        <div><SubmitButton size="sm" disabled={disabled}>บันทึกค่าธรรมเนียม{CHANNEL_NAME[ch]}</SubmitButton></div>
      </form>
    </Panel>
  );
}

function FromField({ live, today, cfg }: { live: boolean; today: string; cfg: PricingCfg }) {
  if (!live) return <p className="text-xs text-muted">ยังไม่มีใครจ่ายในช่องทางนี้ ค่าที่บันทึกมีผลทันที</p>;
  return (
    <Label hint={`ลดลง: มีผลวันนี้ได้ · ขึ้น: ต้องเป็นวันที่ ${formatThaiDate(addDays(today, NOTICE_DAYS))} หรือหลังจากนั้น`}>
      มีผลตั้งแต่
      <Input name="from" type="date" min={today} defaultValue={cfg.next?.from ?? today} className="w-48" />
    </Label>
  );
}

function SpecialTerms({ terms }: { terms: TermsRow[] }) {
  return (
    <Panel>
      <PanelHeader title="เงื่อนไขพิเศษรายคน" action={<span className="text-xs text-muted">ตั้งที่หน้าบัญชีเทรนเนอร์</span>} />
      {terms.length === 0 ? (
        <p className="p-4 text-[15px] text-muted">ยังไม่มี ทุกคนใช้ค่าตามระดับ</p>
      ) : (
        <ul className="divide-y divide-line">
          {terms.map((t) => (
            <li key={t.trainer_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
              <Link href={`/admin/users/${t.trainer_id}`} className="font-medium text-brand-ink underline-offset-4 hover:underline">{one(t.trainer)?.full_name ?? "เทรนเนอร์"}</Link>
              <span className="num text-sm text-muted">
                {[t.fee_pct != null && `ค่าธรรมเนียม ${t.fee_pct}%`, t.hold_days != null && `รอ ${t.hold_days} วัน`, t.rank && `ระดับ ${RANKS[t.rank as keyof typeof RANKS]?.label ?? t.rank}${t.rank_mode === "fixed" ? " (คงที่)" : " ขึ้นไป"}`, t.until ? `ถึง ${formatThaiDate(t.until)}` : "ไม่มีวันหมด"].filter(Boolean).join(" · ")}
              </span>
              <form action={adminClearTerms} className="ml-auto">
                <input type="hidden" name="user_id" value={t.trainer_id} />
                <input type="hidden" name="back" value="/admin/pricing" />
                <ConfirmButton message="ยกเลิกเงื่อนไขพิเศษ? เทรนเนอร์กลับไปใช้ค่าตามระดับตั้งแต่การชำระเงินครั้งถัดไป" className="text-sm font-medium text-red">ยกเลิก</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SessionForm({ cfg, disabled, live }: { cfg: PricingCfg; disabled: boolean; live: boolean }) {
  const s = cfg.session;
  return (
    <Panel>
      <PanelHeader title="ราคาเทรนที่ยิม" action={<LiveBadge live={live} what="เทรนที่ยิม" />} />
      <form action={adminSaveSessionPricing} className="flex flex-col gap-4 p-4">
        <p className="text-sm text-muted">ราคากลางทำให้ราคาตลาดนิ่ง เทรนเนอร์ที่ต่ำกว่าระดับที่เลือกใช้ราคากลางของระดับตัวเอง ตั้งราคาพิเศษรายคนได้ที่หน้าบัญชีเทรนเนอร์ (ขั้น 3)</p>
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 pr-3 font-medium">ราคากลาง</th>
                <th className="py-1.5 pr-3 font-medium">ต่อครั้ง (บาท)</th>
                <th className="py-1.5 pr-3 font-medium">ทดลอง (บาท)</th>
              </tr>
            </thead>
            <tbody>
              {PRICING_RANKS.map((r) => (
                <tr key={r} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-semibold whitespace-nowrap" style={{ color: RANKS[r].color }}>{RANKS[r].label}</th>
                  <td className="py-2 pr-3"><Input name={`rate_${r}`} type="number" inputMode="numeric" min={1} max={100000} defaultValue={baht(s.standard[r].rate)} required className="num w-24" aria-label={`ราคากลาง ${RANKS[r].label} ต่อครั้ง`} /></td>
                  <td className="py-2 pr-3"><Input name={`trial_${r}`} type="number" inputMode="numeric" min={1} max={100000} defaultValue={baht(s.standard[r].trial)} required className="num w-24" aria-label={`ราคาทดลอง ${RANKS[r].label}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Label hint="ต่ำกว่านี้ใช้ราคากลาง">
            ตั้งราคาเองได้ตั้งแต่
            <Select name="own_from" defaultValue={s.ownFrom}>
              {PRICING_RANKS.map((r) => <option key={r} value={r}>{RANKS[r].label} ขึ้นไป</option>)}
              <option value="none">ไม่มี (ทุกคนใช้ราคากลาง)</option>
            </Select>
          </Label>
          <Label hint="สำหรับคนที่ตั้งเอง">ราคาต่ำสุดต่อครั้ง (บาท)<Input name="rate_min" type="number" min={1} max={100000} defaultValue={baht(s.rateMin)} required className="num" /></Label>
          <Label hint="สำหรับคนที่ตั้งเอง">ราคาสูงสุดต่อครั้ง (บาท)<Input name="rate_max" type="number" min={1} max={100000} defaultValue={baht(s.rateMax)} required className="num" /></Label>
          <Label hint="ไม่มีทดลองฟรี: อย่างน้อย ฿1">ราคาทดลองต่ำสุด (บาท)<Input name="trial_min" type="number" min={1} max={100000} defaultValue={baht(s.trialMin)} required className="num" /></Label>
          <Label hint="เทรนนอกยิม เช่น บ้านลูกค้า">ค่าเดินทางสูงสุด (บาท)<Input name="travel_max" type="number" min={0} max={10000} defaultValue={baht(s.travelMax)} required className="num" /></Label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">แพ็กเป็นครั้งที่ขาย (เพิ่ม แก้ ลบได้ สูงสุด {MAX_PACK_OPTIONS} แบบ ไม่เกิน {PACK_MAX_SESSIONS} ครั้ง)</legend>
          <PackRows initial={s.packs} max={MAX_PACK_OPTIONS} maxSessions={PACK_MAX_SESSIONS} exampleRate={s.standard.gold.rate} exampleLabel="Gold" />
          <p className="text-xs text-muted">ส่วนลดคิดจากราคาต่อครั้ง แพ็กใหญ่ต้องลดไม่น้อยกว่าแพ็กเล็ก · วันใช้ได้นับจากวันจ่าย ลูกค้าเห็นก่อนจ่าย · แพ็กที่ขายไปแล้วไม่เปลี่ยน ลิงก์ที่ยังไม่จ่ายของแพ็กที่ลบแล้วจ่ายไม่ได้ · ป่วยขอขยายเวลาได้ที่ เทรนเนอร์ที่ยิม</p>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">แพ็กใหญ่สุดที่แต่ละระดับขายได้ (เทรนเนอร์ได้เงินทั้งก้อน จึงจำกัดตามระดับ)</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {PRICING_RANKS.map((r) => (
              <Label key={r}><span style={{ color: RANKS[r].color }}>{RANKS[r].label}</span>
                <Select name={`max_pack_${r}`} defaultValue={String(s.maxPack[r])}>{[...new Set([...s.packs.map((p) => p.sessions), s.maxPack[r]])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 1 ? "1 ครั้ง (ทดลอง)" : `ถึง ${n} ครั้ง`}</option>)}</Select>
              </Label>
            ))}
          </div>
        </fieldset>
        <div className="sm:max-w-xs">
          <Label hint="ยังไม่ได้เทรนเลย คืนเต็ม · เงินเทรนเนอร์และยิมรออย่างน้อยเท่านี้ก่อนถอน · 0 = ปิด">ลูกค้าเปลี่ยนใจขอคืนเต็มได้ภายใน (วัน)<Input name="cooling_off" type="number" inputMode="numeric" min={0} max={30} defaultValue={s.coolingOffDays} required className="num" /></Label>
        </div>
        <div><SubmitButton size="sm" disabled={disabled}>บันทึกราคาเทรนที่ยิม</SubmitButton></div>
      </form>
    </Panel>
  );
}

function MonthlyForm({ cfg, disabled }: { cfg: PricingCfg; disabled: boolean }) {
  const m = cfg.monthly;
  return (
    <Panel>
      <PanelHeader title="แพ็กเหมารายเดือน (ที่ยิม)" action={m.on ? <Badge tone="green">เปิดขาย</Badge> : <Badge>ปิด</Badge>} />
      <form action={adminSaveMonthlyPricing} className="flex flex-col gap-4 p-4">
        <p className="text-sm text-muted">ลูกค้าเทรนกับเทรนเนอร์คนเดียวที่ยิมเดียว กี่วันก็ได้ในเดือน วันละ 1 ครั้ง จนครบเดือน (เฉพาะที่ยิม ไม่รวมนอกยิม) เทรนเนอร์ได้เงินทั้งก้อนหลังพ้นวันรอถอนของระดับ ยิมที่เก็บค่าเข้าต่อครั้งต้องตั้งค่าเข้าเหมาเดือนก่อนจึงขายที่ยิมนั้นได้</p>
        <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="on" defaultChecked={m.on} className="size-4" /> เปิดขายแพ็กเหมาเดือน</label>
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 pr-3 font-medium">ราคากลาง</th>
                <th className="py-1.5 pr-3 font-medium">ต่อเดือน (บาท)</th>
                {m.plans.map((p) => <th key={p.months} className="hidden py-1.5 pr-3 font-medium sm:table-cell">{p.months} เดือน</th>)}
              </tr>
            </thead>
            <tbody>
              {PRICING_RANKS.map((r) => (
                <tr key={r} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-semibold whitespace-nowrap" style={{ color: RANKS[r].color }}>{RANKS[r].label}</th>
                  <td className="py-2 pr-3"><Input name={`month_${r}`} type="number" inputMode="numeric" min={1} max={1000000} defaultValue={baht(m.standard[r])} required className="num w-28" aria-label={`ราคากลางเหมาเดือน ${RANKS[r].label}`} /></td>
                  {m.plans.map((p) => <td key={p.months} className="num hidden py-2 pr-3 text-sm text-muted sm:table-cell">{formatTHB(planPrice(m.standard[r], p))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">แพ็กที่ขาย (เพิ่ม แก้ ลบได้ สูงสุด {MONTHLY_MAX_PLANS} แบบ)</legend>
          <MonthlyRows initial={m.plans} max={MONTHLY_MAX_PLANS} maxMonths={MONTHLY_MAX_MONTHS} exampleRate={m.standard.gold} exampleLabel="Gold" />
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">เหมานานสุดที่แต่ละระดับขายได้ (เดือน)</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {PRICING_RANKS.map((r) => (
              <Label key={r}><span style={{ color: RANKS[r].color }}>{RANKS[r].label}</span><Input name={`max_months_${r}`} type="number" inputMode="numeric" min={1} max={MONTHLY_MAX_MONTHS} defaultValue={m.maxMonths[r]} required className="num" /></Label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Label hint="สำหรับคนที่ตั้งราคาเองได้">ราคาเหมาเดือนต่ำสุด (บาท)<Input name="month_min" type="number" min={1} max={1000000} defaultValue={baht(m.min)} required className="num" /></Label>
          <Label hint="ทั้งคนที่ตั้งเองและคำขอปรับราคา">ราคาเหมาเดือนสูงสุด (บาท)<Input name="month_max" type="number" min={1} max={1000000} defaultValue={baht(m.max)} required className="num" /></Label>
        </div>
        <div><SubmitButton size="sm" disabled={disabled}>บันทึกแพ็กเหมาเดือน</SubmitButton></div>
      </form>
    </Panel>
  );
}

function GymForms({ cfg, live, today, disabled }: { cfg: PricingCfg; live: boolean; today: string; disabled: boolean }) {
  const g = cfg.gym;
  const shown = cfg.next ?? { gymFeePct: g.feePct, gymHoldDays: g.holdDays };
  return (
    <>
      <Panel>
        <PanelHeader title="ค่าธรรมเนียมยิม" action={<LiveBadge live={live} what="ยิมพาร์ทเนอร์" />} />
        <form action={adminSaveFees} className="flex flex-col gap-4 p-4">
          <input type="hidden" name="part" value="gym" />
          <p className="text-sm text-muted">หักจากสิ่งที่ยิมขายในแอป (บัตรรายวัน สมาชิก บัตรเทรนเนอร์ PT ของยิม และค่าเข้าจากเซสชันเทรนเนอร์)</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Label hint={cfg.next && cfg.next.gymFeePct !== g.feePct ? `ตอนนี้ ${g.feePct}%` : undefined}>ค่าธรรมเนียม (%)<Input name="gym_fee" type="number" min={0} max={50} step={0.5} defaultValue={shown.gymFeePct} required className="num" /></Label>
            <Label hint={cfg.next && cfg.next.gymHoldDays !== g.holdDays ? `ตอนนี้ ${g.holdDays} วัน` : "นับจากวันที่ลูกค้าจ่าย"}>วันรอถอน<Input name="gym_hold" type="number" min={0} max={30} defaultValue={shown.gymHoldDays} required className="num" /></Label>
          </div>
          <FromField live={live} today={today} cfg={cfg} />
          <div><SubmitButton size="sm" disabled={disabled}>บันทึกค่าธรรมเนียมยิม</SubmitButton></div>
        </form>
      </Panel>
      <Panel>
        <PanelHeader title="ช่วงราคาที่ยิมตั้งได้" />
        <form action={adminSaveGymLimits} className="flex flex-col gap-4 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Label>บัตรรายวันต่ำสุด (บาท)<Input name="pass_min" type="number" min={1} max={100000} defaultValue={baht(g.passMin)} required className="num" /></Label>
            <Label>บัตรรายวันสูงสุด (บาท)<Input name="pass_max" type="number" min={1} max={100000} defaultValue={baht(g.passMax)} required className="num" /></Label>
            <Label>สมาชิกรายเดือนต่ำสุด (บาท)<Input name="member_min" type="number" min={0} max={1000000} defaultValue={baht(g.memberMin)} required className="num" /></Label>
            <Label hint="ยิมตั้ง 0 ได้ (ไม่เก็บ)">ค่าเข้าต่อครั้งสูงสุด (บาท)<Input name="venue_max" type="number" min={0} max={100000} defaultValue={baht(g.venueMax)} required className="num" /></Label>
            <Label hint="สำหรับแพ็กเหมาเดือนของเทรนเนอร์">ค่าเข้าเหมาเดือนสูงสุด (บาท)<Input name="venue_month_max" type="number" min={0} max={100000} defaultValue={baht(g.venueMonthMax)} required className="num" /></Label>
          </div>
          <div><SubmitButton size="sm" disabled={disabled}>บันทึกช่วงราคา</SubmitButton></div>
        </form>
      </Panel>
    </>
  );
}
