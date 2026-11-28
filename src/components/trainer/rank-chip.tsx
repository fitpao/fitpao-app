import Link from "next/link";
import { Medal } from "lucide-react";
import { RANKS, type Rank } from "@/lib/rank";

export function RankChip({ rank }: { rank: Rank }) {
  const r = RANKS[rank];
  return (
    <Link
      href="/trainer/rank"
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold hover:brightness-95"
      style={{ background: r.soft, color: r.color }}
      aria-label={`ระดับโค้ช ${r.label}`}
    >
      <Medal size={16} aria-hidden /> {r.label}
    </Link>
  );
}
