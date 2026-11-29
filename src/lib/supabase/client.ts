// DEMO BUILD ONLY (branch demo-6.63, never main) (browser)
import { qaClient } from "./qa-mock";
type Real = ReturnType<typeof import("@supabase/ssr").createBrowserClient>;
export function createClient(): Real { return qaClient(null) as unknown as Real; }
