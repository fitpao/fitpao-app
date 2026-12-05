/**
 * E-signatures (README 6.67): what a finger drew on the pad, kept as SVG path commands on a 600×200 box
 * ("M12 34L13 35…"). Only M/L and whole numbers, so it can be drawn back with <path d=…> safely. Pure (both sides).
 */
export const SIG_W = 600;
export const SIG_H = 200;
const MAX = 40000;

/** the strokes if they're a real drawing (enough points, inside the box), else null */
export function cleanStrokes(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (s.length < 20 || s.length > MAX || !/^([ML]\d{1,3} \d{1,3})+$/.test(s)) return null;
  const pts = [...s.matchAll(/[ML](\d+) (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (pts.some(([x, y]) => x > SIG_W || y > SIG_H)) return null;
  // a dot or a short dash isn't a signature: some points, spread over some width
  const xs = pts.map((p) => p[0]);
  if (pts.length < 8 || Math.max(...xs) - Math.min(...xs) < 40) return null;
  return s;
}

/** points from the pad (pixels on a pad of the given size) → path commands on the 600×200 box */
export function toStrokes(lines: { x: number; y: number }[][], w: number, h: number): string {
  const sx = SIG_W / (w || SIG_W), sy = SIG_H / (h || SIG_H);
  const c = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
  let out = "";
  for (const line of lines) {
    let last = "";
    line.forEach((p, i) => {
      const cmd = `${i === 0 ? "M" : "L"}${c(p.x * sx, SIG_W)} ${c(p.y * sy, SIG_H)}`;
      if (cmd.slice(1) !== last) out += cmd;
      last = cmd.slice(1);
    });
  }
  return out.length > MAX ? out.slice(0, out.lastIndexOf("M", MAX)) : out;
}

/** how long after the start a client can still sign for a session that was checked in by QR */
export const SIGN_AFTER_H = 24;
/**
 * Can the client sign for this ที่ยิม session now? "checkin": it's booked and in the check-in window, signing also checks
 * it in (uses one session, as the QR does); "after": checked in already, not signed yet, within a day of the start.
 */
export function signMode(s: { status: string; starts_at: string; signed_at?: string | null }, now: number, canCheckIn: (start: number, now: number) => boolean): "checkin" | "after" | null {
  const start = Date.parse(s.starts_at);
  if (s.signed_at) return null;
  if (s.status === "booked") return canCheckIn(start, now) ? "checkin" : null;
  if (s.status === "done") return now <= start + SIGN_AFTER_H * 3600_000 ? "after" : null;
  return null;
}
