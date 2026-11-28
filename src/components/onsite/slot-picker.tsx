import { SubmitButton } from "@/components/ui/submit-button";

const label = (t: number) => new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(t));

/** pick one of the trainer's open hours and book it for this pack (the server checks everything again) */
export function SlotPicker({ packId, starts, action, cta = "นัด", hidden }: { packId: string; starts: number[]; action: (f: FormData) => Promise<void>; cta?: string; hidden?: Record<string, string> }) {
  if (!starts.length) return <p className="text-sm text-muted">ไม่มีเวลาว่างใน 14 วันข้างหน้า</p>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="pack_id" value={packId} />
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <select name="start" required className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-[15px]" aria-label="เลือกเวลา">
        {starts.slice(0, 80).map((t) => <option key={t} value={t}>{label(t)}</option>)}
      </select>
      <SubmitButton size="sm">{cta}</SubmitButton>
    </form>
  );
}
