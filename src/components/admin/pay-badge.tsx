import { Badge } from "@/components/ui/misc";

export function PayBadge({ status }: { status: string }) {
  const m: Record<string, { t: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
    succeeded: { t: "สำเร็จ", tone: "green" }, pending: { t: "รอชำระ", tone: "yellow" }, failed: { t: "ไม่สำเร็จ", tone: "red" }, refunded: { t: "คืนเงินแล้ว", tone: "neutral" },
  };
  const x = m[status] ?? { t: status, tone: "neutral" as const };
  return <Badge tone={x.tone}>{x.t}</Badge>;
}
