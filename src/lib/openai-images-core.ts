/**
 * The OpenAI Images call itself, without "server-only" so the tests can run it with a fake fetch. The key is passed
 * in by lib/openai-images.ts (server only), which reads OPENAI_API_KEY; nothing here reads the environment.
 */
import { openAiError, outputFormat, type AiBackground, type AiQuality, type AiSize } from "@/lib/ai-images";

export interface ImageCall {
  mode: "generate" | "edit";
  prompt: string;
  model: string;
  size: AiSize;
  quality: AiQuality;
  background: AiBackground;
  n: number;
  /** edit only: the reference pictures' bytes */
  refs?: { type: string; data: Uint8Array }[];
  /** hashed id of the admin, for OpenAI's abuse checks (safety_identifier) */
  safety: string;
}

export type ImageResult =
  | { ok: true; images: Uint8Array[]; tokensIn: number; tokensOut: number }
  | { ok: false; error: string; status: number };

/** builds the JSON body for /images/generations or /images/edits (exported for the tests) */
export function requestBody(c: ImageCall) {
  const body: Record<string, unknown> = {
    model: c.model,
    prompt: c.prompt,
    n: c.n,
    size: c.size,
    quality: c.quality,
    background: c.background,
    output_format: outputFormat(),
    output_compression: 90,
    moderation: "auto",
    safety_identifier: c.safety,
  };
  if (c.mode === "edit") {
    body.images = (c.refs ?? []).map((r) => ({ image_url: `data:${r.type};base64,${Buffer.from(r.data).toString("base64")}` }));
    // keeps faces and logos from the reference closer (only gpt-image-1.5 takes this field)
    if (c.model === "gpt-image-1.5") body.input_fidelity = "high";
  }
  return body;
}

/**
 * One call to OpenAI. Waits up to timeoutMs (a high-quality picture can take a minute or more).
 * Never throws: an error comes back as words for the admin.
 */
export async function postImages(c: ImageCall, key: string | undefined, opts: { base?: string; fetcher?: typeof fetch; timeoutMs?: number } = {}): Promise<ImageResult> {
  if (!key) return { ok: false, status: 503, error: "ยังไม่ได้ตั้ง OPENAI_API_KEY ฝั่งเซิร์ฟเวอร์" };
  const fetcher = opts.fetcher ?? fetch;
  const url = `${(opts.base || "https://api.openai.com/v1").replace(/\/$/, "")}/images/${c.mode === "edit" ? "edits" : "generations"}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 170_000);
  try {
    const r = await fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(requestBody(c)),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json: { data?: { b64_json?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; error?: { code?: string | null; type?: string; message?: string } } = {};
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON: an outage page */
    }
    if (!r.ok) {
      // the log keeps OpenAI's own words for the team; the admin sees ours
      console.error("[openai-images]", r.status, json.error?.code ?? json.error?.type ?? "", (json.error?.message ?? text).slice(0, 300));
      return { ok: false, status: r.status, error: openAiError(r.status, json.error?.code ?? json.error?.type) };
    }
    const images = (json.data ?? []).map((d) => d.b64_json).filter((s): s is string => !!s).map((s) => new Uint8Array(Buffer.from(s, "base64")));
    if (!images.length) return { ok: false, status: 502, error: "OpenAI ไม่ได้ส่งภาพกลับมา ลองใหม่อีกครั้ง" };
    return { ok: true, images, tokensIn: json.usage?.input_tokens ?? 0, tokensOut: json.usage?.output_tokens ?? 0 };
  } catch (e) {
    console.error("[openai-images] fetch failed", e instanceof Error ? e.message : e);
    return { ok: false, status: 0, error: openAiError(0) };
  } finally {
    clearTimeout(timer);
  }
}
