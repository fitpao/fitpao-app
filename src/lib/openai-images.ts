import "server-only";
import { AI_MODELS, DEFAULT_MODEL } from "@/lib/ai-images";
import { postImages, type ImageCall, type ImageResult } from "@/lib/openai-images-core";
export type { ImageCall, ImageResult } from "@/lib/openai-images-core";

/**
 * OpenAI Images API (README 6.48), called from the server only: the key is OPENAI_API_KEY (never NEXT_PUBLIC_, never
 * sent to a browser). Text → picture is POST /v1/images/generations; editing with reference pictures is
 * POST /v1/images/edits with the pictures as base64 data URLs in the JSON body. GPT Image models answer with base64
 * (no URLs), so the server saves the bytes to Supabase Storage itself.
 */
export const openAiReady = () => !!process.env.OPENAI_API_KEY?.trim();

/** OPENAI_IMAGE_MODEL if it's one the back office knows, else the default */
export function imageModel() {
  const m = process.env.OPENAI_IMAGE_MODEL?.trim();
  return m && AI_MODELS.some((x) => x.id === m) ? m : DEFAULT_MODEL;
}


/** one call to OpenAI with the server's key (OPENAI_BASE_URL may point to a proxy; default api.openai.com) */
export function callOpenAiImages(c: ImageCall, opts: { fetcher?: typeof fetch; timeoutMs?: number } = {}): Promise<ImageResult> {
  return postImages(c, process.env.OPENAI_API_KEY?.trim(), { ...opts, base: process.env.OPENAI_BASE_URL?.trim() });
}
