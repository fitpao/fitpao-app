/**
 * Bank account numbers, sealed so the admin can transfer by hand without the database holding them in clear text.
 * AES-256-GCM with BANK_ACCOUNT_KEY (32 random bytes, base64; server only). "v1:" + base64(iv | tag | ciphertext).
 * A wrong key or a changed value opens to null (GCM checks the tag), never to a wrong number.
 * No "server-only" import so it can be unit-tested; only server code imports it.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export function keyFrom(b64: string | undefined | null): Buffer | null {
  if (!b64) return null;
  const k = Buffer.from(b64.trim(), "base64");
  return k.length === 32 ? k : null;
}

export function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}

export function unseal(sealed: string | null | undefined, key: Buffer): string | null {
  if (!sealed?.startsWith("v1:")) return null;
  try {
    const raw = Buffer.from(sealed.slice(3), "base64");
    if (raw.length < 29) return null;
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** 123-4-56789-0 style for reading out loud at the bank app */
export const groupAccount = (n: string) => n.replace(/^(\d{3})(\d)(\d{5})(\d+)$/, "$1-$2-$3-$4");
