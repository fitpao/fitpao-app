"use client";

import { useState } from "react";
import { Check, Palette } from "lucide-react";

/**
 * Pick a colour by tapping a swatch (README 6.66) instead of the browser's colour box. The form still sends the same
 * fields: `single` → one hex (`name`), `pair` → two hexes (`name1`, `name2`) for a campaign's gradient. Every preset keeps
 * white text readable. "สีอื่น" opens the colour boxes for anything else.
 */

export const BRAND_COLORS: { name: string; hex: string }[] = [
  { name: "ม่วงฟิตเป้า", hex: "#7047eb" }, { name: "ม่วงเข้ม", hex: "#321574" }, { name: "คราม", hex: "#4338ca" }, { name: "น้ำเงิน", hex: "#1d4ed8" },
  { name: "กรมท่า", hex: "#1e3a8a" }, { name: "ฟ้า", hex: "#0369a1" }, { name: "ทะเล", hex: "#0f766e" }, { name: "เขียว", hex: "#15803d" },
  { name: "เขียวไลม์", hex: "#4d7c0f" }, { name: "ทอง", hex: "#b45309" }, { name: "ส้ม", hex: "#c2410c" }, { name: "แดง", hex: "#b91c1c" },
  { name: "ชมพู", hex: "#be185d" }, { name: "บานเย็น", hex: "#a21caf" }, { name: "น้ำตาล", hex: "#78350f" }, { name: "เทาเข้ม", hex: "#334155" },
  { name: "ดำ", hex: "#111827" },
];

export const CAMPAIGN_THEMES: { name: string; tone: [string, string] }[] = [
  { name: "ม่วงฟิตเป้า", tone: ["#8a66f2", "#3c1f8f"] }, { name: "ม่วงไลม์", tone: ["#6238dd", "#3f6212"] }, { name: "คราม", tone: ["#6366f1", "#312e81"] },
  { name: "กรมท่า", tone: ["#1d4e86", "#0b1f36"] }, { name: "ฟ้าทะเล", tone: ["#0284c7", "#0c4a6e"] }, { name: "เขียวมรกต", tone: ["#0b6e50", "#053b2a"] },
  { name: "เขียวสด", tone: ["#16a34a", "#14532d"] }, { name: "ทองส้ม", tone: ["#d97706", "#78350f"] }, { name: "ส้มแดง", tone: ["#c2410c", "#7c2d12"] },
  { name: "แดงเทศกาล", tone: ["#dc2626", "#7f1d1d"] }, { name: "ชมพู", tone: ["#db2777", "#701a3e"] }, { name: "บานเย็น", tone: ["#c026d3", "#581c87"] },
  { name: "พระอาทิตย์ตก", tone: ["#f97316", "#9d174d"] }, { name: "ราตรี", tone: ["#4c1d95", "#020617"] }, { name: "ดำทอง", tone: ["#a16207", "#111827"] },
  { name: "เทาเข้ม", tone: ["#475569", "#0f172a"] },
];

const swatch = (on: boolean) =>
  `relative grid size-11 place-items-center rounded-full ring-offset-2 ring-offset-surface transition-transform hover:scale-105 ${on ? "ring-[3px] ring-brand" : "ring-1 ring-black/10"}`;

export function ColorChoice(props: { mode: "single"; name: string; defaultValue?: string; label?: string } | { mode: "pair"; name1: string; name2: string; defaultValue?: [string, string]; label?: string }) {
  const pair = props.mode === "pair";
  const first: [string, string] = pair ? (props.defaultValue ?? CAMPAIGN_THEMES[0].tone) : [props.defaultValue ?? BRAND_COLORS[1].hex, props.defaultValue ?? BRAND_COLORS[1].hex];
  const [tone, setTone] = useState<[string, string]>(first);
  const [own, setOwn] = useState(false);
  const label = props.label ?? (pair ? "สีการ์ด" : "สีแบรนด์");
  const presets = pair ? CAMPAIGN_THEMES.map((t) => ({ name: t.name, tone: t.tone })) : BRAND_COLORS.map((c) => ({ name: c.name, tone: [c.hex, c.hex] as [string, string] }));
  const same = (t: [string, string]) => t[0].toLowerCase() === tone[0].toLowerCase() && (!pair || t[1].toLowerCase() === tone[1].toLowerCase());
  const picked = presets.find((p) => same(p.tone));
  const bg = (t: [string, string]) => (pair ? `linear-gradient(125deg, ${t[0]}, ${t[1]})` : t[0]);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex w-full items-center justify-between text-sm font-medium">
        <span>{label}</span>
        <span className="text-[13px] font-normal text-muted">{picked ? picked.name : "สีที่เลือกเอง"}</span>
      </legend>
      {pair ? (
        <>
          <input type="hidden" name={props.name1} value={tone[0]} />
          <input type="hidden" name={props.name2} value={tone[1]} />
        </>
      ) : (
        <input type="hidden" name={props.name} value={tone[0]} />
      )}
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2.5">
        {presets.map((p) => {
          const on = same(p.tone);
          return (
            <button key={p.name} type="button" role="radio" aria-checked={on} aria-label={p.name} title={p.name} onClick={() => { setTone(p.tone); setOwn(false); }} className={swatch(on)} style={{ background: bg(p.tone) }}>
              {on && <Check size={18} className="text-white drop-shadow" aria-hidden />}
            </button>
          );
        })}
        <button type="button" aria-expanded={own} onClick={() => setOwn(!own)} className={`${swatch(!picked)} bg-surface-2 text-brand-ink`} aria-label="เลือกสีอื่น" title="สีอื่น">
          <Palette size={18} aria-hidden />
        </button>
      </div>
      {(own || !picked) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-3 text-sm">
          <label className="flex items-center gap-2">{pair ? "สี 1" : "สี"}<input type="color" value={tone[0]} onChange={(e) => setTone(pair ? [e.target.value, tone[1]] : [e.target.value, e.target.value])} className="h-9 w-14 cursor-pointer rounded-lg border border-line" /></label>
          {pair && <label className="flex items-center gap-2">สี 2<input type="color" value={tone[1]} onChange={(e) => setTone([tone[0], e.target.value])} className="h-9 w-14 cursor-pointer rounded-lg border border-line" /></label>}
          <span className="text-xs text-muted">เลือกโทนเข้มพอให้ตัวหนังสือสีขาวอ่านง่าย</span>
        </div>
      )}
      {pair && <span aria-hidden className="mt-1 h-10 w-full rounded-xl" style={{ background: bg(tone) }} />}
    </fieldset>
  );
}
