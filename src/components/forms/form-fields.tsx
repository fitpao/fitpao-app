// A trainer form (lib/tool-forms.ts) as fields to fill in the app, or its answers to read (README 6.67).
// Plain inputs (no state), so it renders on the server; names are "a:<key>" as lib/client-forms.ts reads them.
import type { Field, FormDef } from "@/lib/tool-forms";
import { fieldBy, NO, YES, type Answers, type Who } from "@/lib/client-forms";

export type FillCtx = { client: string; trainer: string; cert: string; date: string; phone: string };
const fillText = (s: string, c: FillCtx) => s.replace(/\{(client|trainer|cert|date|phone)\}/g, (_, k: keyof FillCtx) => c[k] || "…");
const input = "w-full rounded-md border border-line bg-surface px-3 py-2 text-[15px] disabled:bg-surface-2 disabled:text-ink";
const cell = "w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-1 text-sm focus:border-brand disabled:text-ink";
const shown = (v: string | undefined) => v ? <span className="font-medium">{v}</span> : <span className="text-muted">–</span>;

function One({ f, k, a, c, view }: { f: Field; k: string; a: Answers; c: FillCtx; view: boolean }) {
  const val = (key: string) => a[key];
  switch (f.t) {
    case "line": {
      const pre = f.fill ? c[f.fill] : undefined;
      return (
        <label className={`flex flex-col gap-1 text-sm ${f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}`}>
          <span className="font-medium">{f.label}</span>
          {view ? <span className="text-[15px]">{shown((val(k) as string) ?? (f.fill && f.fill !== "client" ? pre : undefined))}</span> : <input name={`a:${k}`} defaultValue={(val(k) as string) ?? pre ?? ""} maxLength={300} className={input} />}
        </label>
      );
    }
    case "lines":
      return (
        <label className="col-span-2 flex flex-col gap-1 text-sm">
          <span className="font-medium">{f.label}</span>
          {view ? <span className="text-[15px] whitespace-pre-line">{shown(val(k) as string)}</span> : <textarea name={`a:${k}`} rows={f.n + 1} maxLength={2000} defaultValue={(val(k) as string) ?? ""} className={input} />}
        </label>
      );
    case "check": {
      const picked = (val(k) as string[] | undefined) ?? [];
      return (
        <fieldset className="col-span-2 flex flex-col gap-1.5 text-sm">
          {f.label && <legend className="mb-1 font-medium">{f.label}</legend>}
          <div className="flex flex-wrap gap-2">
            {f.options.map((o) => (
              <label key={o} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[15px] ${picked.includes(o) ? "border-brand bg-brand-soft text-brand-ink" : "border-line"} ${view && !picked.includes(o) ? "opacity-50" : ""}`}>
                <input type="checkbox" name={`a:${k}`} value={o} defaultChecked={picked.includes(o)} disabled={view} className="size-4 accent-[var(--brand)]" />{o}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
    case "yesno":
      return (
        <fieldset className="col-span-2 overflow-hidden rounded-[10px] border border-line text-sm">
          <legend className="sr-only">{f.label}</legend>
          <div className="grid grid-cols-[1fr_auto_auto] bg-surface-2 px-3 py-2 font-medium"><span>{f.label}</span><span className="w-14 text-center">{YES}</span><span className="w-14 text-center">{NO}</span></div>
          {f.items.map((item, ii) => {
            const key = `${k}.${ii}`, v = val(key) as string | undefined;
            return (
              <div key={item} className={`grid grid-cols-[1fr_auto_auto] items-center border-t border-line px-3 py-2 ${v === YES ? "bg-yellow-soft" : ""}`}>
                <span className="text-[15px]">{item}</span>
                {[YES, NO].map((o) => <label key={o} className="grid w-14 place-items-center"><input type="radio" name={`a:${key}`} value={o} defaultChecked={v === o} disabled={view} aria-label={`${item}: ${o}`} className="size-5 accent-[var(--brand)]" /></label>)}
              </div>
            );
          })}
        </fieldset>
      );
    case "table":
      return (
        <div className="col-span-2 overflow-x-auto rounded-[10px] border border-line">
          <table className="w-full min-w-[520px] table-fixed border-collapse text-sm">
            {f.widths && <colgroup>{f.widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>}
            <thead className="bg-surface-2"><tr>{f.cols.map((h) => <th key={h} className="border-b border-line px-2 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {Array.from({ length: f.rows }, (_, r) => (
                <tr key={r} className="border-t border-line">
                  {f.cols.map((h, cI) => (
                    <td key={cI} className="border-l border-line first:border-l-0">
                      {cI === 0 && f.first ? <span className="block px-2 py-1 text-[13px]">{f.first[r]}</span>
                        : view ? <span className="block px-2 py-1">{(val(`${k}.${r}.${cI}`) as string) ?? ""}</span>
                        : <input name={`a:${k}.${r}.${cI}`} defaultValue={(val(`${k}.${r}.${cI}`) as string) ?? ""} maxLength={200} aria-label={`${h} แถว ${r + 1}`} className={cell} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "text":
      return <p className={`col-span-2 text-sm whitespace-pre-line ${f.tone === "note" ? "rounded-[10px] bg-brand-soft/60 px-3 py-2" : f.tone === "warn" ? "rounded-r-[10px] border-l-4 border-yellow bg-yellow-soft px-3 py-2" : "text-[15px]"}`}>{fillText(f.body, c)}</p>;
    case "list":
      return <ol className="col-span-2 flex list-decimal flex-col gap-1.5 pl-6 text-[15px]">{f.items.map((x) => <li key={x}>{fillText(x, c)}</li>)}</ol>;
    case "info":
      return (
        <ol className="col-span-2 grid gap-3 sm:grid-cols-2">
          {f.items.map((x, i) => (
            <li key={x.title} className="rounded-[12px] border border-line p-3 text-sm">
              <p className="font-semibold">{i + 1}. {x.title}</p><p className="mt-1">{x.what}</p><p className="mt-1"><b>ฝึกอย่างไร:</b> {x.train}</p><p><b>วัดอย่างไร:</b> {x.test}</p>
            </li>
          ))}
        </ol>
      );
    case "sign":
      return null; // signing is the e-signature at the end of the form
  }
}

/**
 * view: everything read-only. edit: the side filling it now (README 6.71) — its blanks are inputs, the other side's are
 * shown as filled (the client reads what the trainer wrote). only: just that side's blanks (the trainer's part on the
 * send page). A part someone writes on paper (a doctor) isn't asked in the app.
 */
export function FormFields({ form, answers = {}, ctx, view = false, edit, only }: { form: FormDef; answers?: Answers; ctx: FillCtx; view?: boolean; edit?: Who; only?: Who }) {
  return (
    <div className="flex flex-col gap-5">
      {form.sections.map((s, si) => {
        const fields = s.fields.map((f, fi) => ({ f, k: `${si}.${fi}`, by: fieldBy(s, f) })).filter((x) => x.f.t !== "sign" && (!only || x.by === only));
        if (!fields.length && (!s.title || only)) return null;
        if (s.by === "other" && !view) return (
          <section key={si} className="flex flex-col gap-2">
            {s.title && <h2 className="border-b border-line pb-1.5 text-[17px] font-semibold">{s.title}</h2>}
            <p className="text-sm text-muted">ส่วนนี้กรอกบนกระดาษ (พิมพ์จากหน้าเทรนเนอร์)</p>
          </section>
        );
        return (
          <section key={si} className="flex flex-col gap-3">
            {s.title && <h2 className="border-b border-line pb-1.5 text-[17px] font-semibold">{s.title}</h2>}
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">{fields.map((x) => <One key={x.k} f={x.f} k={x.k} a={answers} c={ctx} view={view || (!!edit && x.by !== edit && x.f.t !== "text" && x.f.t !== "list" && x.f.t !== "info")} />)}</div>
          </section>
        );
      })}
    </div>
  );
}
