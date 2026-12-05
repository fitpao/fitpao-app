import { SIG_H, SIG_W } from "@/lib/signature";
import { formatDateTime } from "@/lib/dates";

/** a saved e-signature drawn back (the strokes are only M/L commands with numbers: checked in the database) */
export function SignatureView({ sig, role }: { sig: { strokes: string; signer_name: string; signed_at: string; device: string }; role?: string }) {
  return (
    <figure className="flex flex-col gap-1">
      <svg viewBox={`0 0 ${SIG_W} ${SIG_H}`} className="h-20 w-60 max-w-full text-ink" role="img" aria-label={`ลายเซ็นของ ${sig.signer_name}`}>
        <path d={/^([ML]\d{1,3} \d{1,3})+$/.test(sig.strokes) ? sig.strokes : ""} fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <figcaption className="text-sm">
        <span className="font-medium">{role ? `${role}: ` : ""}{sig.signer_name}</span>
        <span className="num block text-xs text-muted">ลงชื่ออิเล็กทรอนิกส์ {formatDateTime(sig.signed_at)} · {sig.device === "trainer" ? "บนเครื่องของเทรนเนอร์" : "บนเครื่องของลูกค้า"}</span>
      </figcaption>
    </figure>
  );
}
