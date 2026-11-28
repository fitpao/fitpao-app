// The paper side of the printable forms (no state here, so it renders on the server or inside the client page).
// Colours are fixed ink-on-white so it prints the same in any theme.
import type { Field, FormDef } from "@/lib/tool-forms";

export type Ctx = { client: string; trainer: string; cert: string; date: string; phone: string };
const BLANK = "..............................";
const fillText = (s: string, c: Ctx) => s.replace(/\{(client|trainer|cert|date|phone)\}/g, (_, k: keyof Ctx) => c[k] || BLANK);
const Box = () => <span className="mt-[3px] inline-block size-[13px] shrink-0 rounded-[3px] border-[1.5px] border-[#0f1c2e]/60" aria-hidden />;

function FieldView({ f, c }: { f: Field; c: Ctx }) {
  switch (f.t) {
    case "line":
      return (
        <div className={`flex items-end gap-2 ${f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}`}>
          <span className="shrink-0">{f.label}</span>
          <span className="min-h-[1.7em] flex-1 border-b border-dotted border-[#0f1c2e]/55 px-1 font-semibold">{f.fill ? c[f.fill] : ""}</span>
        </div>
      );
    case "lines":
      return (
        <div className="col-span-2">
          <p>{f.label}</p>
          {Array.from({ length: f.n }, (_, i) => <div key={i} className="h-8 border-b border-dotted border-[#0f1c2e]/55" />)}
        </div>
      );
    case "check":
      return (
        <div className="col-span-2 flex flex-wrap items-start gap-x-5 gap-y-1.5">
          {f.label && <span className="min-w-0 font-medium">{f.label}</span>}
          {f.options.map((o) => <span key={o} className="inline-flex items-start gap-1.5"><Box />{o}</span>)}
        </div>
      );
    case "yesno":
      return (
        <table className="col-span-2 w-full border-collapse text-[0.95em]">
          <thead><tr className="bg-[#f3effe]"><th className="border border-[#17172b]/30 px-2 py-1.5 text-left font-semibold">{f.label}</th><th className="w-12 border border-[#17172b]/30 px-1 font-semibold">ใช่</th><th className="w-12 border border-[#17172b]/30 px-1 font-semibold">ไม่ใช่</th><th className="w-[34%] border border-[#17172b]/30 px-2 text-left font-semibold">รายละเอียด</th></tr></thead>
          <tbody>{f.items.map((x) => <tr key={x}><td className="border border-[#17172b]/30 px-2 py-1.5">{x}</td><td className="border border-[#17172b]/30 text-center"><Box /></td><td className="border border-[#17172b]/30 text-center"><Box /></td><td className="border border-[#17172b]/30" /></tr>)}</tbody>
        </table>
      );
    case "table":
      return (
        <div className="col-span-2 overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[480px] table-fixed border-collapse text-[0.92em] print:min-w-0">
            {f.widths && <colgroup>{f.widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>}
            <thead><tr className="bg-[#f3effe]">{f.cols.map((h) => <th key={h} className="border border-[#17172b]/30 px-1.5 py-1.5 text-left font-semibold">{h}</th>)}</tr></thead>
            <tbody>{Array.from({ length: f.rows }, (_, i) => <tr key={i}>{f.cols.map((_, j) => <td key={j} className="h-9 border border-[#17172b]/30 px-1.5">{j === 0 ? f.first?.[i] : null}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case "text":
      return <p className={`col-span-2 whitespace-pre-line ${f.tone === "note" ? "rounded-lg bg-[#f6f3ff] px-3 py-2 text-[0.94em]" : f.tone === "warn" ? "rounded-r-lg border-l-4 border-[#ff5a2e] bg-[#fff4ee] px-3 py-2 text-[0.94em]" : ""}`}>{fillText(f.body, c)}</p>;
    case "list":
      return <ol className="col-span-2 flex list-decimal flex-col gap-1.5 pl-6">{f.items.map((x) => <li key={x}>{fillText(x, c)}</li>)}</ol>;
    case "sign":
      return (
        <div className={`col-span-2 mt-3 grid gap-x-8 gap-y-6 ${f.who.length > 1 ? "sm:grid-cols-2 print:grid-cols-2" : "sm:max-w-[50%]"} ${f.who.length > 2 ? "lg:grid-cols-3 print:grid-cols-3" : ""}`}>
          {f.who.map((w) => (
            <div key={w.role} className="flex flex-col gap-1.5">
              <div className="flex items-end gap-2"><span>ลงชื่อ</span><span className="h-8 flex-1 border-b border-dotted border-[#0f1c2e]/55" /><span>{w.role}</span></div>
              <p className="text-center">( {w.fill ? c[w.fill] || BLANK : BLANK} )</p>
              <div className="flex items-end gap-2"><span>วันที่</span><span className="h-7 flex-1 border-b border-dotted border-[#0f1c2e]/55" /></div>
            </div>
          ))}
        </div>
      );
    case "info":
      return (
        <ol className="col-span-2 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
          {f.items.map((x, i) => (
            <li key={x.title} className={`rounded-xl border border-[#0f1c2e]/15 p-3 ${i === f.items.length - 1 ? "sm:col-span-2 print:col-span-2" : ""}`}>
              <p className="flex items-center gap-2 text-[1.05em] font-bold"><span className="grid size-7 place-items-center rounded-full bg-[#ff5a2e] text-sm text-white">{i + 1}</span>{x.title}</p>
              <p className="mt-1">{x.what}</p>
              <p className="mt-1"><b>ฝึกอย่างไร:</b> {x.train}</p>
              <p><b>วัดอย่างไร:</b> {x.test}</p>
            </li>
          ))}
        </ol>
      );
  }
}

export function Paper({ f, c }: { f: FormDef; c: Ctx }) {
  const copy = (k: number) => (
    <div key={k} className={k > 0 ? "mt-8 border-t-2 border-dashed border-[#17172b]/30 pt-8" : ""}>
      <div className="mb-4 flex items-start justify-between gap-4 border-b-2 border-[#321574] pb-3">
        <div className="min-w-0">
          <p className="font-display text-[1.05em] font-bold">{c.trainer}</p>
          <p className="text-[0.88em] text-[#55657a]">{c.cert}{c.phone ? ` · ${c.phone}` : ""}</p>
        </div>
        <p className="shrink-0 text-right text-[0.8em] text-[#55657a]">fitpao<br />ฟิตเป้า</p>
      </div>
      <h2 className="font-display mb-4 text-center text-[1.45em] leading-tight font-bold">{f.title}</h2>
      <div className="flex flex-col gap-5">
        {f.sections.map((s, i) => (
          <section key={i} className="break-inside-avoid-page">
            {s.title && <h3 className="mb-2.5 rounded-md bg-[#321574] px-2.5 py-1 font-semibold text-white">{s.title}</h3>}
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">{s.fields.map((x, j) => <FieldView key={j} f={x} c={c} />)}</div>
          </section>
        ))}
      </div>
      <p className="mt-6 text-right text-[0.75em] text-[#8a84a3]">สร้างด้วยเครื่องมือเทรนเนอร์ ฟิตเป้า · {c.date}</p>
    </div>
  );
  return (
    <article className="paper rounded-2xl border border-line bg-white p-5 text-[13.5px] leading-relaxed text-[#0f1c2e] shadow-sm md:p-10 md:text-[14.5px]" aria-label={`ตัวอย่าง ${f.title}`}>
      {Array.from({ length: f.copies ?? 1 }, (_, k) => copy(k))}
    </article>
  );
}

