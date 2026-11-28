import { NextResponse } from "next/server";
import { getProvider } from "@/lib/payments";
import { applyPaymentEvent } from "@/lib/payments/service";

// POST /api/payments/webhook/beam | /api/payments/webhook/stripe | /api/payments/webhook/omise
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider: id } = await params;
  const provider = getProvider(id);
  if (!provider || id === "mock") return NextResponse.json({ error: "unknown provider" }, { status: 404 });

  try {
    const event = await provider.parseWebhook(request);
    if (!event) return NextResponse.json({ received: true, ignored: true });
    const result = await applyPaymentEvent(event);
    return NextResponse.json({ received: true, result });
  } catch (e) {
    console.error(`[webhook:${id}]`, e);
    // 400 = gateway จะส่งซ้ำภายหลัง
    return NextResponse.json({ error: "invalid webhook" }, { status: 400 });
  }
}
