// DEMO BUILD ONLY (branch demo-6.63, never main): fake Supabase over fixtures, no database.
// Who is signed in comes from the `qa_role` cookie set at /demo.
import "server-only";
import { cookies } from "next/headers";
import { QA_USERS, qaClient } from "./qa-mock";
type Real = ReturnType<typeof import("@supabase/ssr").createServerClient>;
async function uid() { const r = (await cookies()).get("qa_role")?.value; return r ? QA_USERS[r] ?? null : null; }
export async function createClient(): Promise<Real> {
  const c = qaClient(await uid());
  c.auth.signOut = async () => { (await cookies()).delete("qa_role"); return { error: null }; };
  return c as unknown as Real;
}
export async function createAuthClient() { return { supabase: await createClient(), forwarded: false }; }
