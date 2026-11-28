import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { audit } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { needsLegal } from "@/lib/legal";
import { runImageJob } from "@/lib/ai-images-data";
import { openAiReady } from "@/lib/openai-images";
import { reportError } from "@/lib/monitoring";
import type { AiRequest } from "@/lib/ai-images";

export const dynamic = "force-dynamic";
// a high-quality picture (or four) can take a few minutes; Vercel Pro/fluid compute allows up to 300 seconds
export const maxDuration = 300;

/**
 * POST /api/admin/ai-images (README 6.48): the back office asks for pictures — from words, or by editing reference
 * pictures already uploaded to the private bucket. Admins only; the OpenAI key never leaves the server.
 * A route (not a server action) so the page can wait on a long call and show progress.
 */
export async function POST(request: Request) {
  // same-site only (the session cookie is SameSite=Lax already; this also stops a stray form post)
  const origin = request.headers.get("origin");
  let foreign = false;
  try { foreign = !!origin && new URL(origin).host !== new URL(request.url).host && origin !== process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, ""); } catch { foreign = true; } // "null" or junk
  if (foreign) {
    return NextResponse.json({ error: "คำขอไม่ได้มาจากหน้าหลังบ้าน" }, { status: 403 });
  }
  const me = await getCurrentProfile();
  if (!me || me.role !== "admin" || me.suspended_at || needsLegal(me)) return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบ" }, { status: 403 });
  if (!openAiReady()) return NextResponse.json({ error: "ยังไม่ได้ตั้ง OPENAI_API_KEY ฝั่งเซิร์ฟเวอร์ (ดู README 6.48)" }, { status: 503 });

  const text = await request.text();
  if (text.length > 20_000) return NextResponse.json({ error: "คำขอยาวเกินไป" }, { status: 413 });
  let b: Partial<AiRequest> = {};
  try {
    b = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "คำขอไม่ถูกต้อง" }, { status: 400 });
  }
  const req: AiRequest = {
    mode: b.mode === "edit" ? "edit" : "generate",
    prompt: String(b.prompt ?? ""),
    style: String(b.style ?? "none") as AiRequest["style"],
    size: String(b.size ?? "1024x1024") as AiRequest["size"],
    quality: String(b.quality ?? "medium") as AiRequest["quality"],
    background: String(b.background ?? "auto") as AiRequest["background"],
    n: Number(b.n ?? 1),
    model: String(b.model ?? ""),
    refs: Array.isArray(b.refs) ? b.refs.map(String).slice(0, 10) : [],
    title: typeof b.title === "string" ? b.title : undefined,
  };
  try {
    const r = await runImageJob(me.id, req);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status || 502 });
    await audit(createAdminClient(), me.id, req.mode === "edit" ? "ai_image_edit" : "ai_image_generate", "ai_image", r.ids[0], { n: r.ids.length, model: req.model, size: req.size, quality: req.quality, prompt: req.prompt.slice(0, 200) });
    return NextResponse.json({ ids: r.ids });
  } catch (e) {
    await reportError(e, { route: "ai-images" });
    return NextResponse.json({ error: "สร้างภาพไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 500 });
  }
}
