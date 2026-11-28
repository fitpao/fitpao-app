import { Check, Info, Medal } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatTHB } from "@/lib/format";
import { formatThaiDate } from "@/lib/dates";
import { loadRank, meets, nextRank, RANK_ORDER, RANK_WINDOW_DAYS, RANKS, type Rank, type RankStats } from "@/lib/rank";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";

export const metadata = { title: "ระดับโค้ช" };

function metrics(st: RankStats, r: Rank) {
  const n = RANKS[r].need;
  return [
    { label: "ลูกค้าที่มีแพ็กเกจใช้งานอยู่", have: st.active, need: n.active, show: `${st.active} / ${n.active} คน` },
    { label: `รายได้ผ่านแอป ${RANK_WINDOW_DAYS} วัน`, have: st.revenue, need: n.revenue, show: `${formatTHB(st.revenue)} / ${formatTHB(n.revenue)}` },
    {
      label: "ลูกค้าต่อแพ็ก", have: st.renewal ?? 100, need: n.renewal,
      show: st.renewal == null ? `ยังไม่มีแพ็กที่หมด / ${n.renewal}%` : `${st.renewal}% / ${n.renewal}%`,
      sub: st.ended ? `ต่อ ${st.renewed} จาก ${st.ended} แพ็กที่หมดใน 180 วัน` : undefined,
    },
    { label: "คะแนนการดูแลลูกค้า", have: st.service ?? 100, need: n.service, show: st.service == null ? `ยังไม่มีข้อมูล / ${n.service}` : `${st.service} / ${n.service}` },
  ];
}

export default async function RankPage() {
  const trainer = await requireRole("trainer");
  const supabase = await createClient();
  const { rank, earned, feePct, holdDays, terms, stats, table, upcoming } = await loadRank(supabase, trainer.id);
  const spec = RANKS[rank];
  const fixed = terms?.rank_mode === "fixed" && !!terms.rank;
  const next = fixed ? null : nextRank(rank);
  const until = terms?.until ? ` ถึง ${formatThaiDate(terms.until)}` : "";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ระดับโค้ช" description={`ประเมินจาก ${RANK_WINDOW_DAYS} วันล่าสุด ยิ่งดูแลลูกค้าดีและลูกค้าต่อแพ็ก ยิ่งได้สิทธิ์มาก`} />

      <section className="flex flex-wrap items-center gap-4 rounded-[14px] p-5" style={{ background: spec.soft }}>
        <span className="grid size-16 shrink-0 place-items-center rounded-full bg-surface"><Medal size={34} style={{ color: spec.color }} aria-hidden /></span>
        <div className="min-w-[13rem] flex-1">
          <p className="text-sm text-ink/70">ระดับของคุณตอนนี้</p>
          <h2 className="font-display text-[28px] leading-tight font-semibold" style={{ color: spec.color }}>{spec.label}</h2>
          <p className="num text-sm text-ink/80">ค่าธรรมเนียม {feePct}% · ถอนได้หลังลูกค้าจ่าย {holdDays} วัน{spec.courseDiscountPct ? ` · ส่วนลดคอร์ส ${spec.courseDiscountPct}%` : ""}</p>
          {terms && (
            <p className="mt-1 text-sm font-medium text-ink">
              เงื่อนไขพิเศษจากแพลตฟอร์ม{until}
              {terms.rank && rank !== earned ? ` · ระดับจากผลงาน ${RANKS[earned].label}` : ""}
            </p>
          )}
        </div>
      </section>

      {/* a dated fee change from the admin: told ahead only when it changes this coach's rank */}
      {upcoming && (upcoming.table[rank].feePct !== table[rank].feePct || upcoming.table[rank].holdDays !== table[rank].holdDays) && (
        <p role="note" className="rounded-[14px] bg-yellow-soft px-4 py-2.5 text-[15px]">
          ตั้งแต่ {formatThaiDate(upcoming.from, "full")} ค่าธรรมเนียมระดับ {spec.label} เป็น {upcoming.table[rank].feePct}% และถอนได้หลังลูกค้าจ่าย {upcoming.table[rank].holdDays} วัน
          {terms?.fee_pct != null || terms?.hold_days != null ? " (เงื่อนไขพิเศษของคุณยังใช้ตามเดิม)" : ""} รายการที่ลูกค้าจ่ายก่อนวันนั้นใช้ค่าเดิม
        </p>
      )}

      {fixed ? (
        <Panel className="p-4 text-[15px]">แพลตฟอร์มกำหนดระดับ {spec.label} ให้คุณ{until} ตัวเลขด้านล่างยังนับต่อตามปกติ</Panel>
      ) : next ? (
        <Panel>
          <PanelHeader title={`อีกนิดถึง ${RANKS[next].label}`} action={<span className="text-xs text-muted">ต้องผ่านครบ 4 ข้อ</span>} />
          <ul className="flex flex-col gap-4 p-4">
            {metrics(stats, next).map((m) => {
              const done = m.have >= m.need;
              const p = m.need ? Math.min(100, Math.round((m.have / m.need) * 100)) : 100;
              return (
                <li key={m.label} className="flex flex-col gap-1.5">
                  <span className="flex items-baseline justify-between gap-3 text-[15px]">
                    <span className="flex items-center gap-1.5">{done ? <Check size={16} className="text-green" aria-label="ผ่านแล้ว" /> : <span className="size-4" />}{m.label}</span>
                    <span className="num shrink-0 text-sm text-muted">{m.show}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <span className={`block h-full rounded-full ${done ? "bg-green" : "bg-brand"}`} style={{ width: `${p}%` }} />
                  </span>
                  {m.sub && <span className="text-xs text-muted">{m.sub}</span>}
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : (
        <Panel className="p-4 text-[15px]">คุณอยู่ระดับสูงสุดแล้ว รักษาตัวเลขทั้ง 4 ข้อไว้เพื่อคงสิทธิ์ Platinum</Panel>
      )}

      <Panel>
        <PanelHeader title="คะแนนการดูแลลูกค้า" action={<span className="num text-sm font-semibold">{stats.service ?? "-"}/100</span>} />
        <ul className="divide-y divide-line">
          {stats.parts.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[15px]">
              <span>{p.label}</span>
              <span className="num shrink-0 text-sm text-muted">{p.total ? `${p.ok}/${p.total}` : "ยังไม่มีข้อมูล"}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <section aria-labelledby="tiers" className="flex flex-col gap-3">
        <h2 id="tiers" className="text-lg font-semibold">สิทธิประโยชน์แต่ละระดับ</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {RANK_ORDER.map((r) => {
            const t = RANKS[r];
            const mine = r === rank;
            return (
              <div key={r} className="flex flex-col gap-3 rounded-[14px] border bg-surface p-4" style={{ borderColor: mine ? t.color : "var(--line)", borderWidth: mine ? 2 : 1 }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-lg font-semibold" style={{ color: t.color }}><Medal size={20} aria-hidden /> {t.label}</span>
                  {mine ? <Badge tone="blue">ระดับของคุณ</Badge> : r !== "bronze" && meets(stats, r) ? <Badge tone="green">ผ่านเงื่อนไข</Badge> : null}
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-md bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">ค่าธรรมเนียม</dt><dd className="num text-lg font-semibold">{table[r].feePct}%</dd></div>
                  <div className="rounded-md bg-surface-2 px-3 py-2"><dt className="text-xs text-muted">เงินพร้อมถอน</dt><dd className="num text-lg font-semibold">{table[r].holdDays} วัน</dd></div>
                </dl>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {t.perks.map((x) => <li key={x} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-green" aria-hidden />{x}</li>)}
                </ul>
                {r !== "bronze" && (
                  <p className="num mt-auto border-t border-line pt-2.5 text-xs text-muted">
                    เงื่อนไข: ลูกค้า {t.need.active}+ คน · รายได้ {formatTHB(t.need.revenue)}+ · ต่อแพ็ก {t.need.renewal}%+ · คะแนนดูแล {t.need.service}+
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
      <p className="flex items-start gap-2 text-xs text-muted">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
        ขึ้นระดับแล้ว ค่าธรรมเนียมและวันรอเคลียร์ใหม่ใช้กับการชำระครั้งถัดไปทันที รายได้นับเฉพาะที่ลูกค้าจ่ายผ่านแอป
      </p>
    </div>
  );
}
