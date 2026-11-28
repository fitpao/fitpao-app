import { notFound } from "next/navigation";
import { business } from "@/lib/business";
import { getPricing } from "@/lib/pricing-data";
import { rankTable, upcomingTable } from "@/lib/pricing";
import { formatThaiDate } from "@/lib/dates";
import { LEGAL, LEGAL_ORDER, type LegalKind } from "@/lib/legal";
import { DisclaimerDoc, HealthConsentDoc, PrivacyDoc, RefundDoc, TermsDoc, TrainerAgreementDoc } from "@/components/legal/docs";

const isKind = (k: string): k is LegalKind => (LEGAL_ORDER as string[]).includes(k);

export function generateStaticParams() {
  return LEGAL_ORDER.map((kind) => ({ kind }));
}

export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  return { title: isKind(kind) ? LEGAL[kind].title : "ไม่พบเอกสาร" };
}

export default async function LegalPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!isKind(kind)) notFound();
  const d = LEGAL[kind];
  const b = business();
  const pricing = await getPricing();
  const body = {
    terms: <TermsDoc b={b} />,
    privacy: <PrivacyDoc b={b} />,
    health: <HealthConsentDoc b={b} />,
    refund: <RefundDoc b={b} />,
    disclaimer: <DisclaimerDoc />,
    trainer: <TrainerAgreementDoc b={b} fees={rankTable(pricing, "online")} upcoming={upcomingTable(pricing, "online")} />,
  }[kind];
  return (
    <article>
      <h1 className="text-2xl font-semibold">{d.title}</h1>
      <p className="mt-1 text-sm text-muted">ฉบับ {d.version} · มีผลตั้งแต่ {formatThaiDate(d.effective, "full")} · สำหรับ{d.audience}</p>
      {body}
    </article>
  );
}
