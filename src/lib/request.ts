import "server-only";
import { headers } from "next/headers";

/** the browser's user agent, kept with each consent as part of the record */
export async function userAgent() {
  return ((await headers()).get("user-agent") ?? "").slice(0, 300) || null;
}
