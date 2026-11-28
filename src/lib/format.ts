export function formatTHB(satang: number, opts: { decimals?: boolean } = {}): string {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    minimumFractionDigits: opts.decimals ? 2 : 0,
    maximumFractionDigits: opts.decimals ? 2 : 0,
  }).format(satang / 100);
}

export function formatKg(kg: number | string | null | undefined): string {
  if (kg === null || kg === undefined || kg === "") return "BW";
  const v = typeof kg === "string" ? parseFloat(kg) : kg;
  return `${Number.isInteger(v) ? v : v.toFixed(1)} kg`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** แยกข้อความเป็นช่วง text/link สำหรับแสดงลิงก์ในแชทอย่างปลอดภัย (ไม่ใช้ dangerouslySetInnerHTML) */
export function splitLinks(text: string): { type: "text" | "link"; value: string }[] {
  const out: { type: "text" | "link"; value: string }[] = [];
  const re = /(https?:\/\/[^\s<]+[^\s<.,;:!?)"'\]])/g;
  let last = 0;
  for (const match of text.matchAll(re)) {
    const i = match.index ?? 0;
    if (i > last) out.push({ type: "text", value: text.slice(last, i) });
    out.push({ type: "link", value: match[0] });
    last = i + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

export function fileExtension(file: File): string {
  const fromName = file.name.split(".").pop()?.toLowerCase();
  if (fromName && fromName.length <= 5) return fromName;
  return file.type.split("/").pop() ?? "bin";
}
