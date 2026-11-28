/**
 * A path on this site that is safe to redirect to (after sign-in, or back from an admin form), or null.
 * Refuses other sites ("//evil.com", "/\evil.com" which browsers read as "//"), control characters,
 * and with a prefix, anything outside that section.
 */
export function safePath(raw: unknown, prefix = "/"): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 300) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  if (prefix !== "/" && raw !== prefix && !raw.startsWith(`${prefix}/`) && !raw.startsWith(`${prefix}?`)) return null;
  return raw;
}
