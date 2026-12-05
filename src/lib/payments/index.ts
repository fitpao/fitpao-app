import "server-only";
import { beamProvider } from "./beam";
import { mockProvider } from "./mock";
import { omiseProvider } from "./omise";
import { stripeProvider } from "./stripe";
import { transferProvider } from "./transfer";
import type { PaymentProvider, ProviderId } from "./types";

const providers: Record<ProviderId, PaymentProvider> = {
  mock: mockProvider,
  stripe: stripeProvider,
  omise: omiseProvider,
  beam: beamProvider,
  // bank transfer or QR, checked by an admin (README 6.63): the first way to pay, Beam comes later
  transfer: transferProvider,
};

export function activeProviderId(): ProviderId {
  const id = (process.env.PAYMENT_PROVIDER ?? "mock") as ProviderId;
  if (id in providers) return id;
  console.error(`[billing] unknown PAYMENT_PROVIDER "${id}" — treated as mock (and refused in production)`);
  return "mock";
}

/**
 * The pretend gateway lets anyone mark their own payment as paid, so it only runs in development
 * or when a demo deployment opts in with ALLOW_MOCK_PAYMENTS=true. A production build with no real
 * gateway configured refuses to take orders instead of handing out free packages.
 */
export const mockAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_MOCK_PAYMENTS === "true";

export function getProvider(id: string = activeProviderId()): PaymentProvider | null {
  return (providers as Record<string, PaymentProvider>)[id] ?? null;
}

export type { PaymentEvent, ProviderId } from "./types";
