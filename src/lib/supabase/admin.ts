// DEMO BUILD ONLY (branch demo-6.63, never main)
import "server-only";
import { qaClient } from "./qa-mock";
type Real = ReturnType<typeof import("@supabase/supabase-js").createClient>;
export function createAdminClient(): Real { return qaClient(null) as unknown as Real; }
