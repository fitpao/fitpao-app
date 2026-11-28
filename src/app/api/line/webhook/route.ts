import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { lineReady, lineReply } from "@/lib/line";
import { lineCodeIn, lineSignatureOk } from "@/lib/remind";
import { overLimit } from "@/lib/rate-limit-db";

export const dynamic = "force-dynamic";

type LineEvent = { type: string; replyToken?: string; source?: { type?: string; userId?: string }; message?: { type?: string; text?: string } };

/**
 * LINE Messaging API webhook (README 6.45). Only LINE can call it (signed with the channel secret). A person links
 * their ฟิตเป้า account by typing the 6-digit code from การแจ้งเตือน in the chat with ฟิตเป้า's LINE account.
 */
export async function POST(request: Request) {
  if (!lineReady()) return NextResponse.json({ error: "LINE is not set up" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 100_000 || !lineSignatureOk(raw, process.env.LINE_CHANNEL_SECRET!, request.headers.get("x-line-signature"))) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  let events: LineEvent[] = [];
  try {
    events = (JSON.parse(raw) as { events?: LineEvent[] }).events ?? [];
  } catch {
    return NextResponse.json({ ok: true });
  }
  const db = createAdminClient();
  for (const e of events.slice(0, 20)) {
    const lineUser = e.source?.type === "user" ? e.source.userId : undefined;
    if (!lineUser || !/^U[0-9a-f]{32}$/.test(lineUser) || !e.replyToken) continue;
    if (e.type === "follow") {
      await lineReply(e.replyToken, "สวัสดีจากฟิตเป้า! เปิดแอป → บัญชี → การแจ้งเตือน → เชื่อม LINE แล้วพิมพ์รหัส 6 หลักในแชทนี้ จะได้รับแจ้งเตือนนัดเทรนทาง LINE");
      continue;
    }
    if (e.type !== "message" || e.message?.type !== "text") continue;
    const code = lineCodeIn(e.message.text ?? "");
    if (!code) {
      await lineReply(e.replyToken, "แชทนี้ใช้ส่งแจ้งเตือนจากฟิตเป้า ถ้าต้องการเชื่อมบัญชี พิมพ์รหัส 6 หลักจากหน้า การแจ้งเตือน ในแอป · คุยกับโค้ชได้ในแอปฟิตเป้า");
      continue;
    }
    // a few tries per LINE account: guessing someone else's 6-digit code would take forever (README 6.52)
    if (await overLimit([["line_try", lineUser]])) {
      await lineReply(e.replyToken, "ลองรหัสหลายครั้งเกินไป รอ 15 นาทีแล้วขอรหัสใหม่ในแอป");
      continue;
    }
    const { data: c } = await db.from("line_link_codes").select("user_id, expires_at").eq("code", code).maybeSingle();
    if (!c || Date.parse(c.expires_at as string) < Date.now()) {
      await lineReply(e.replyToken, "รหัสนี้ไม่ถูกต้องหรือหมดอายุแล้ว ขอรหัสใหม่ในแอป (ใช้ได้ 10 นาที)");
      continue;
    }
    await db.from("line_link_codes").delete().eq("code", code);
    // one LINE account per ฟิตเป้า account (and the other way round): an older link moves here
    await db.from("line_links").delete().or(`user_id.eq.${c.user_id},line_user_id.eq.${lineUser}`);
    const { error } = await db.from("line_links").insert({ user_id: c.user_id, line_user_id: lineUser });
    await lineReply(e.replyToken, error ? "เชื่อมไม่สำเร็จ ลองขอรหัสใหม่อีกครั้ง" : "เชื่อม LINE กับฟิตเป้าแล้ว ✓ จะแจ้งเตือนก่อนนัดเทรนและเรื่องนัดทางแชทนี้ ปิดได้ในแอป → การแจ้งเตือน");
  }
  return NextResponse.json({ ok: true });
}
