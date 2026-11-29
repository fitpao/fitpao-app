"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { CalendarRange, Calculator, MapPin, RotateCcw, Smartphone } from "lucide-react";
import { submitPriceSheet } from "@/actions/coach";
import { ProofFields } from "@/components/coach/price-ask";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field";
import { Badge } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { GROUP_LABEL, SOURCE_LABEL, suggestFrom, type SheetGroup, type SheetRow } from "@/lib/price-sheet";

const baht = (satang: number) => `฿${Math.round(satang / 100).toLocaleString("th-TH")}`;
const ICON: Record<SheetGroup, typeof Smartphone> = { online: Smartphone, session: MapPin, monthly: CalendarRange };
const SOURCE_TONE = { standard: "neutral", approved: "blue", own: "green" } as const;
/** what the helper says at the top of each group */
const HELP: Record<SheetGroup, string> = {
  online: "ใส่ราคาแพ็กเกจสั้นสุด แพ็กเกจยาวคิดให้",
  session: "ใส่ราคา 1 ครั้ง แพ็กอื่นคิดให้ตามส่วนลด",
  monthly: "ใส่ราคาเหมาเดือนแรก แพ็กยาวคิดให้ตามส่วนลด",
};

/**
 * ตารางปรับราคา (README 6.37–6.38): one row per pack, sorted by pack, every price in one place. Type a new price in any
 * row; changed rows say what will happen (sent to the admin, or saved now for a rank that sets its own price); one
 * reason and proof covers them all. Rows waiting for the admin come prefilled with the price asked.
 * ตัวช่วยคำนวณ: typing the 1-session (or first month, or shortest package) price fills the packs that have no price of
 * their own; packs with one get a suggestion to take or leave; every box stays editable.
 */
export function PriceSheet({ rows, userId, canSend }: { rows: SheetRow[]; userId: string; canSend: boolean }) {
  const [state, action] = useActionState(submitPriceSheet, null);
  const initial = useMemo(() => Object.fromEntries(rows.map((r) => [r.key, String(Math.round((r.pending ?? r.current) / 100))])), [rows]);
  const [values, setValues] = useState(initial);
  // rows typed by hand: the helper leaves them alone
  const [manual, setManual] = useState<Set<string>>(new Set());
  // after a save the page comes back with new prices: start from them
  useEffect(() => { setValues(initial); setManual(new Set()); }, [initial]);
  const parse = (raw: string | undefined) => (/^\d{1,7}$/.test(raw ?? "") ? Number(raw) * 100 : NaN);
  const satang = (k: string) => parse(values[k]);
  const was = (r: SheetRow) => r.pending ?? r.current;
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const isBase = (k: string) => rows.some((r) => r.calc?.base === k);
  /** the base row's price now: what was typed, else what it was */
  const baseNow = (k: string) => { const v = satang(k); return v > 0 ? v : was(byKey.get(k)!); };
  const baseMoved = (k: string) => { const v = satang(k); return v > 0 && v !== was(byKey.get(k)!); };
  const edited = rows.filter((r) => !r.locked && satang(r.key) !== was(r));
  const needsAdmin = edited.length ? edited.some((r) => r.group === "online" || !r.ownNow) : rows.some((r) => r.group === "online" || !r.ownNow);
  const groups = (["online", "session", "monthly"] as SheetGroup[]).filter((g) => rows.some((r) => r.group === g));

  const type = (r: SheetRow, raw: string) => {
    const v = parse(raw);
    setValues((x) => {
      const next = { ...x, [r.key]: raw };
      if (!isBase(r.key)) return next;
      // a base row: the rows figured from it follow (unless typed by hand, priced on their own, or waiting);
      // back to where it was, they go back too
      for (const d of rows) {
        if (d.calc?.base !== r.key || !d.calc.auto || !d.follows || d.pending != null || d.locked || manual.has(d.key)) continue;
        const s = v === was(r) ? was(d) : suggestFrom(d, v);
        if (s != null) next[d.key] = String(s / 100);
      }
      return next;
    });
    if (!isBase(r.key)) setManual((m) => new Set(m).add(r.key));
  };
  /** the group's button: every row with a suggestion takes it */
  const fillAll = (g: SheetGroup) => {
    setValues((x) => {
      const next = { ...x };
      for (const d of rows) {
        if (d.group !== g || !d.calc || d.locked) continue;
        const s = suggestFrom(d, baseNow(d.calc.base));
        if (s != null) next[d.key] = String(s / 100);
      }
      return next;
    });
    setManual(new Set());
  };

  return (
    <form action={action} aria-label="ตารางปรับราคา" className="flex flex-col gap-4">
      {groups.map((g) => {
        const Icon = ICON[g];
        const list = rows.filter((r) => r.group === g);
        const helps = list.some((r) => r.calc && !r.locked);
        return (
          <section key={g} aria-label={GROUP_LABEL[g]} className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
            <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 text-[17px] font-semibold"><Icon size={18} aria-hidden /> {GROUP_LABEL[g]}</h2>
            {helps && canSend && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-brand-soft/40 px-4 py-2.5 text-sm">
                <Calculator size={16} aria-hidden className="shrink-0 text-brand-ink" />
                <span className="min-w-0 flex-1"><b>ตัวช่วยคำนวณ</b> <span className="text-muted">{HELP[g]}</span></span>
                <Button type="button" size="sm" variant="secondary" onClick={() => fillAll(g)}>คำนวณทุกแพ็ก</Button>
              </div>
            )}
            <div className="hidden grid-cols-[minmax(0,1fr)_7rem_9rem_10rem] gap-3 border-b border-line bg-surface-2 px-4 py-2 text-xs font-medium text-muted sm:grid">
              <span>แพ็ก</span><span className="text-right">ราคากลาง</span><span className="text-right">ลูกค้าเห็นตอนนี้</span><span>ราคาใหม่ (บาท)</span>
            </div>
            <ul className="divide-y divide-line">
              {list.map((r) => {
                const v = satang(r.key);
                const changed = !r.locked && v !== was(r);
                const bad = values[r.key] !== "" && (Number.isNaN(v) || v < r.floor || v > r.cap);
                // the helper speaks once the row it is figured from was changed
                const sug = r.calc && !r.locked && canSend && baseMoved(r.calc.base) ? suggestFrom(r, baseNow(r.calc.base)) : null;
                return (
                  <li key={r.key} className={`grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_7rem_9rem_10rem] ${changed ? "bg-brand-soft/50" : ""}`}>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-medium">{r.label}{r.athlete && <Badge tone="blue">นักกีฬา</Badge>}</p>
                      {r.note && <p className="text-xs text-muted">{r.note}</p>}
                      {/* phone: the two prices under the name */}
                      <p className="num mt-0.5 text-xs text-muted sm:hidden"><span className="whitespace-nowrap">ราคากลาง {baht(r.standard)}</span> · <span className="whitespace-nowrap">ตอนนี้ <span className="font-semibold text-ink">{baht(r.current)}</span></span></p>
                      {sug != null && (sug === v
                        ? <p className="num mt-1 inline-flex items-center gap-1 text-xs text-muted"><Calculator size={12} aria-hidden /> คำนวณให้: {r.calc!.hint}</p>
                        : <div className="mt-1 flex flex-col gap-0.5 text-xs">
                            <span className="num flex flex-wrap items-center gap-1.5"><Calculator size={12} aria-hidden className="text-muted" /> แนะนำ <b className="text-[13px]">{baht(sug)}</b>
                              <button type="button" className="rounded-full border border-brand px-2 py-0.5 font-semibold text-brand-ink" aria-label={`ใช้ราคาแนะนำ ${r.label}`}
                                onClick={() => { setValues((x) => ({ ...x, [r.key]: String(sug / 100) })); setManual((m) => { const n = new Set(m); n.delete(r.key); return n; }); }}>ใช้ราคานี้</button></span>
                            <span className="num text-muted">{r.calc!.hint}</span>
                          </div>)}
                    </div>
                    <span className="num hidden text-right text-sm text-muted sm:block">{baht(r.standard)}</span>
                    <span className="hidden text-right sm:block"><span className="num block font-semibold">{baht(r.current)}</span><Badge tone={SOURCE_TONE[r.source]}>{SOURCE_LABEL[r.source]}</Badge></span>
                    {r.locked ? <p className="text-xs text-muted">{r.locked}</p> : <div className="flex flex-col gap-1">
                      <input name={`price:${r.key}`} inputMode="numeric" aria-label={`ราคาใหม่ ${r.label} (บาท)`} value={values[r.key] ?? ""} disabled={!canSend}
                        onChange={(e) => type(r, e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                        className={`num h-10 w-full rounded-md border bg-surface px-3 text-right text-[15px] ${bad ? "border-red" : changed ? "border-brand" : "border-line"}`} />
                      {bad ? <span className="text-xs text-red">{r.ownNow && r.group !== "online" ? "ช่วงที่ตั้งได้" : "ไม่ต่ำกว่าราคากลาง"} {baht(r.floor)}–{baht(r.cap)}</span>
                        : changed ? <Badge tone={r.ownNow && r.group !== "online" ? "green" : "blue"}>{r.ownNow && r.group !== "online" ? "บันทึกแล้วใช้ทันที" : "จะส่งให้แอดมิน"}</Badge>
                        : r.pending != null ? <Badge tone="yellow">รออนุมัติ {baht(r.pending)}</Badge> : null}
                    </div>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {canSend && (
        <section aria-label="ส่งราคาใหม่" className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] p-4">
          <p className="text-[15px] font-semibold">{edited.length ? `แก้ราคา ${edited.length} แพ็ก` : "ใส่ราคาใหม่ในช่องของแพ็กที่อยากปรับ"}</p>
          {edited.length > 0 && needsAdmin && (
            <>
              <p className="text-sm text-muted">แนบเหตุผลและหลักฐานครั้งเดียวใช้กับทุกแพ็กที่แก้ แอดมินตรวจแล้วกดอนุมัติ ลูกค้าที่เลือกคุณจะเห็นราคาใหม่ทันที (ระหว่างรอ ลูกค้าจ่ายราคาเดิม)</p>
              <ProofFields userId={userId} />
            </>
          )}
          <FormError message={state && !state.ok ? state.error : undefined} />
          {state?.ok && !edited.length && <p role="status" className="rounded-md bg-green-soft px-3 py-2 text-sm">{state.message}</p>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton disabled={!edited.length}>{needsAdmin ? `ส่งให้แอดมินอนุมัติ${edited.length ? ` (${edited.length} แพ็ก)` : ""}` : `บันทึกราคา${edited.length ? ` (${edited.length} แพ็ก)` : ""}`}</SubmitButton>
            {edited.length > 0 && <Button type="button" variant="ghost" onClick={() => { setValues(initial); setManual(new Set()); }}><RotateCcw size={16} aria-hidden /> คืนค่าเดิม</Button>}
          </div>
        </section>
      )}
    </form>
  );
}
