import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseUrl } from "@/lib/env";
import { checkRequest, dailyLimit, extOf, fullPrompt, imageSize, safetyId, sniffType, type AiRequest, type AiSlot, type AiStatus } from "@/lib/ai-images";
import { callOpenAiImages, type ImageResult } from "@/lib/openai-images";

/** AI images (README 6.48): the library, the places in the app, and the job that makes pictures. Server only. */

export const AI_COLS = "id, kind, prompt, title, model, size, quality, background, status, path, public_path, ref_paths, parent_id, width, height, bytes, tokens_in, tokens_out, reject_reason, created_by, created_at, decided_by, decided_at";
export interface AiImageRow {
  id: string; kind: "generate" | "edit"; prompt: string; title: string | null; model: string; size: string; quality: string; background: string;
  status: AiStatus; path: string; public_path: string | null; ref_paths: string[]; parent_id: string | null; width: number | null; height: number | null;
  bytes: number | null; tokens_in: number | null; tokens_out: number | null; reject_reason: string | null; created_by: string | null; created_at: string;
  decided_by: string | null; decided_at: string | null;
}

/** an approved picture's address (public bucket ai-assets) */
export const assetUrl = (publicPath: string | null | undefined) =>
  publicPath ? `${supabaseUrl().replace(/\/$/, "")}/storage/v1/object/public/ai-assets/${publicPath}` : null;

/** short signed links to private pictures (drafts and references), one call for many */
export async function signedUrls(paths: string[], seconds = 3600): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return {};
  const { data } = await createAdminClient().storage.from("ai-drafts").createSignedUrls(unique, seconds);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
}

export async function listImages(status: AiStatus | "all", limit = 60) {
  let q = createAdminClient().from("ai_images").select(AI_COLS).order("created_at", { ascending: false }).limit(limit);
  if (status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return (data ?? []) as AiImageRow[];
}

export async function getImage(id: string) {
  const { data } = await createAdminClient().from("ai_images").select(AI_COLS).eq("id", id).maybeSingle();
  return (data ?? null) as AiImageRow | null;
}

/** how many pictures this admin made in the last 24 hours */
export async function usedToday(adminId: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await createAdminClient().from("ai_images").select("id", { count: "exact", head: true }).eq("created_by", adminId).gte("created_at", since);
  return count ?? 0;
}

export interface SlotRow { slot: string; image_id: string; public_path: string; alt: string; updated_at: string }
export async function slotRows() {
  const { data } = await createAdminClient().from("ai_image_slots").select("slot, image_id, public_path, alt, updated_at");
  return (data ?? []) as SlotRow[];
}

/**
 * The places in the app with an approved picture, once per request. A page asks for its slots and falls back to
 * the old look when a slot is empty (or before the SQL is run).
 */
export const aiSlots = cache(async (): Promise<Partial<Record<AiSlot, { src: string; alt: string }>>> => {
  try {
    const { data, error } = await createAdminClient().from("ai_image_slots").select("slot, public_path, alt");
    if (error) return {};
    return Object.fromEntries((data ?? []).map((r) => [r.slot, { src: assetUrl(r.public_path as string)!, alt: (r.alt as string) ?? "" }]));
  } catch {
    return {};
  }
});

/**
 * Makes pictures for one request from the back office: checks it, fetches the reference pictures from the private
 * bucket, calls OpenAI, saves every picture as a draft (ai-drafts/drafts/{id}.webp) and a library row.
 */
export async function runImageJob(adminId: string, req: AiRequest, call: (c: Parameters<typeof callOpenAiImages>[0]) => Promise<ImageResult> = callOpenAiImages): Promise<{ ok: true; ids: string[] } | { ok: false; error: string; status: number }> {
  const db = createAdminClient();
  const limit = dailyLimit(process.env.AI_IMAGE_DAILY_LIMIT);
  const bad = checkRequest(req, adminId, await usedToday(adminId), limit);
  if (bad) return { ok: false, error: bad, status: 400 };

  const refs: { type: string; data: Uint8Array }[] = [];
  for (const p of req.refs) {
    const { data, error } = await db.storage.from("ai-drafts").download(p);
    if (error || !data) return { ok: false, error: "เปิดภาพอ้างอิงไม่ได้ ลองอัปโหลดใหม่", status: 400 };
    const bytes = new Uint8Array(await data.arrayBuffer());
    const type = sniffType(bytes);
    if (!type) return { ok: false, error: "ภาพอ้างอิงต้องเป็น PNG, JPG หรือ WebP", status: 400 };
    refs.push({ type, data: bytes });
  }

  const result = await call({
    mode: req.mode, prompt: fullPrompt(req.style, req.prompt), model: req.model, size: req.size, quality: req.quality,
    background: req.background, n: req.n, refs, safety: await safetyId(adminId),
  });
  if (!result.ok) return result;

  const parent = req.refs.find((p) => p.startsWith("drafts/"))?.slice(7, 43) ?? null;
  const ids: string[] = [];
  const perImage = (n: number) => Math.round(n / result.images.length);
  for (const img of result.images) {
    const type = sniffType(img) ?? "image/webp";
    const id = crypto.randomUUID();
    const path = `drafts/${id}.${extOf(type)}`;
    const up = await db.storage.from("ai-drafts").upload(path, img, { contentType: type, upsert: false, cacheControl: "3600" });
    if (up.error) {
      console.error("[ai-images] save failed", up.error.message);
      continue;
    }
    const dim = imageSize(img);
    const { error } = await db.from("ai_images").insert({
      id, kind: req.mode, prompt: req.prompt.trim(), title: req.title?.trim() || null, model: req.model, size: req.size, quality: req.quality,
      background: req.background, status: "draft", path, ref_paths: req.refs, parent_id: parent, width: dim?.w ?? null, height: dim?.h ?? null,
      bytes: img.byteLength, tokens_in: perImage(result.tokensIn), tokens_out: perImage(result.tokensOut), created_by: adminId,
    });
    if (error) {
      console.error("[ai-images] row failed", error.message);
      await db.storage.from("ai-drafts").remove([path]);
      continue;
    }
    ids.push(id);
  }
  if (!ids.length) return { ok: false, error: "บันทึกภาพไม่สำเร็จ ลองใหม่อีกครั้ง", status: 500 };
  return { ok: true, ids };
}
