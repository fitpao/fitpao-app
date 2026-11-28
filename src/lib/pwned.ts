import { createHash } from "node:crypto";

/**
 * Has this password shown up in a known data breach? (Have I Been Pwned "Pwned Passwords", free, no key.)
 * Only the first 5 characters of the password's SHA-1 hash leave the server; the answer is every breached hash that
 * starts with them (padded with fake rows), and the match is found here. The password itself is never sent.
 * Returns how many times it was seen (0 = not found), or null when the service didn't answer (then the password is
 * allowed: an outage shouldn't stop sign-ups). Supabase's own check (Pro plan) can run as well.
 */
export async function pwnedCount(password: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  const hash = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "fitpao-password-check" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    for (const line of (await res.text()).split("\n")) {
      const [s, n] = line.trim().split(":");
      if (s === suffix) return Number(n) || 0;
    }
    return 0;
  } catch {
    return null;
  }
}

export const PWNED_ERROR = "รหัสผ่านนี้เคยหลุดในเหตุข้อมูลรั่วของเว็บอื่น คนร้ายลองใช้เป็นอันดับแรก ตั้งรหัสใหม่ที่ไม่เคยใช้ที่ไหน (เช่น 3–4 คำต่อกัน)";
