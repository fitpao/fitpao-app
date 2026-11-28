import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { sessionById } from "@/lib/onsite-data";
import { sessionIcs } from "@/lib/my-sessions";

/**
 * One session at the gym as a calendar file (README 6.44): the phone opens it and offers to add it to the calendar,
 * with a reminder 2 hours before. Only the client of the session (or its trainer) gets it.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getCurrentProfile();
  if (!me) return NextResponse.json({ error: "ต้องเข้าสู่ระบบก่อน" }, { status: 401 });
  const { id } = await params;
  const s = await sessionById(id);
  if (!s || (s.client_id !== me.id && s.trainer_id !== me.id)) return NextResponse.json({ error: "ไม่พบนัดนี้" }, { status: 404 });
  const other = s.client_id === me.id ? s.trainer?.full_name ?? "เทรนเนอร์" : s.client?.full_name ?? "ลูกค้า";
  const where = s.pack?.mode === "mobile" ? `นอกยิม · ${s.pack.place_label ?? ""}` : s.gym?.name ?? "ยิม";
  const day = new Date(Date.parse(s.starts_at) + 7 * 3600_000).toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new NextResponse(sessionIcs(s.id, s.starts_at, other, where), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="fitpao-${day}.ics"`,
      "cache-control": "private, no-store",
    },
  });
}
