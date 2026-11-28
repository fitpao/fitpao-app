// AI images (README 6.48): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_SLOTS, checkRequest, dailyLimit, DEFAULT_MODEL, fullPrompt, imageSize, isSlot, openAiError, safetyId, sniffType, type AiRequest } from "./ai-images";
import { postImages, requestBody, type ImageCall } from "./openai-images-core";

const ADMIN = "11111111-2222-4333-8444-555555555555";
const R = (o: Partial<AiRequest> = {}): AiRequest => ({ mode: "generate", prompt: "ไอคอนดัมเบล 3D", style: "icon3d", size: "1024x1024", quality: "medium", background: "auto", n: 1, model: DEFAULT_MODEL, refs: [], ...o });

test("a request from the back office is checked", () => {
  assert.equal(checkRequest(R(), ADMIN, 0, 40), null);
  assert.match(checkRequest(R({ prompt: " a " }), ADMIN, 0, 40)!, /อย่างน้อย 3/);
  assert.match(checkRequest(R({ prompt: "x".repeat(4001) }), ADMIN, 0, 40)!, /ยาวเกิน/);
  assert.match(checkRequest(R({ size: "999x999" as never }), ADMIN, 0, 40)!, /ขนาด/);
  assert.match(checkRequest(R({ model: "dall-e-2" }), ADMIN, 0, 40)!, /โมเดล/, "only the GPT Image models offered");
  assert.match(checkRequest(R({ n: 5 }), ADMIN, 0, 40)!, /1–4/);
  assert.match(checkRequest(R({ n: 2 }), ADMIN, 39, 40)!, /ครบ 40/, "the daily cap counts the pictures asked for");
  assert.match(checkRequest(R({ refs: [`refs/${ADMIN}/a.png`] }), ADMIN, 0, 40)!, /ไม่ใช้ภาพอ้างอิง/);
});

test("editing needs references from this admin's folder or the library", () => {
  const E = (refs: string[]) => checkRequest(R({ mode: "edit", refs }), ADMIN, 0, 40);
  assert.match(E([])!, /อย่างน้อย 1/);
  assert.equal(E([`refs/${ADMIN}/1700000000-ab12cd34.png`]), null);
  assert.equal(E(["drafts/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.webp"]), null, "a library picture");
  assert.match(E(["refs/99999999-2222-4333-8444-555555555555/x.png"])!, /ไม่ถูกต้อง/, "another admin's upload");
  assert.match(E(["../secret.png"])!, /ไม่ถูกต้อง/);
  assert.match(E([`refs/${ADMIN}/a.png`, `refs/${ADMIN}/b.png`, `refs/${ADMIN}/c.png`, `refs/${ADMIN}/d.png`, `refs/${ADMIN}/e.png`])!, /ไม่เกิน 4/);
});

test("brand style goes first, the admin's words after", () => {
  assert.match(fullPrompt("icon3d", "ดัมเบล"), /^Soft 3D clay-style icon[\s\S]*\n\nดัมเบล$/);
  assert.equal(fullPrompt("none", "  ดัมเบล  "), "ดัมเบล");
});

test("limits and places", () => {
  assert.equal(dailyLimit(undefined), 40);
  assert.equal(dailyLimit("100"), 100);
  assert.equal(dailyLimit("-3"), 40);
  assert.equal(dailyLimit("99999"), 1000);
  assert.ok(isSlot("home.banner") && !isSlot("home.hacked"));
  assert.ok(AI_SLOTS.every((s) => /^[a-z0-9][a-z0-9._-]{2,59}$/.test(s.slot)), "slot names fit the database check");
});

test("OpenAI errors become words for the admin", () => {
  assert.match(openAiError(401), /OPENAI_API_KEY/);
  assert.match(openAiError(429, "insufficient_quota"), /เครดิต/);
  assert.match(openAiError(429), /ถี่/);
  assert.match(openAiError(400, "moderation_blocked"), /นโยบาย/);
  assert.match(openAiError(403), /ยืนยันองค์กร/);
});

test("the admin's id is hashed before it goes to OpenAI", async () => {
  const s = await safetyId(ADMIN);
  assert.match(s, /^[0-9a-f]{32}$/);
  assert.ok(!s.includes("1111"), "not the raw id");
  assert.equal(s, await safetyId(ADMIN), "the same admin, the same id");
});

// a 1x1 PNG, the header of a 1536x1024 VP8X WebP and of a 640x480 JPEG
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const webp = () => { const b = new Uint8Array(30); b.set([0x52, 0x49, 0x46, 0x46], 0); b.set([0x57, 0x45, 0x42, 0x50], 8); b.set([0x56, 0x50, 0x38, 0x58], 12); const w = 1535, h = 1023; b.set([w & 255, (w >> 8) & 255, w >> 16], 24); b.set([h & 255, (h >> 8) & 255, h >> 16], 27); return b; };
const jpeg = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03]);

test("picture type and size from the bytes", () => {
  assert.equal(sniffType(PNG), "image/png");
  assert.deepEqual(imageSize(PNG), { w: 1, h: 1 });
  assert.equal(sniffType(webp()), "image/webp");
  assert.deepEqual(imageSize(webp()), { w: 1536, h: 1024 });
  assert.equal(sniffType(jpeg()), "image/jpeg");
  assert.deepEqual(imageSize(jpeg()), { w: 640, h: 480 });
  assert.equal(sniffType(new TextEncoder().encode("<html>")), null);
});

const CALL: ImageCall = { mode: "generate", prompt: "a dumbbell", model: DEFAULT_MODEL, size: "1024x1024", quality: "low", background: "transparent", n: 2, safety: "abc" };

test("the request OpenAI gets", () => {
  const g = requestBody(CALL);
  assert.equal(g.model, DEFAULT_MODEL);
  assert.equal(g.output_format, "webp", "transparency needs png or webp");
  assert.equal(g.safety_identifier, "abc");
  assert.ok(!("images" in g) && !("user" in g), "no references, no deprecated user field");
  const e = requestBody({ ...CALL, mode: "edit", refs: [{ type: "image/png", data: PNG }] });
  assert.match((e.images as { image_url: string }[])[0].image_url, /^data:image\/png;base64,iVBOR/);
  assert.ok(!("input_fidelity" in e), "only gpt-image-1.5 takes input_fidelity");
  assert.equal(requestBody({ ...CALL, mode: "edit", model: "gpt-image-1.5", refs: [] }).input_fidelity, "high");
});

test("calling OpenAI: key on the server, pictures back as bytes", async () => {
  let seen: { url: string; auth: string; body: Record<string, unknown> } | null = null;
  const ok: typeof fetch = async (url, init) => {
    seen = { url: String(url), auth: new Headers(init?.headers).get("authorization") ?? "", body: JSON.parse(String(init?.body)) };
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from(PNG).toString("base64") }, { b64_json: Buffer.from(PNG).toString("base64") }], usage: { input_tokens: 20, output_tokens: 300 } }), { status: 200 });
  };
  const r = await postImages(CALL, "sk-test", { fetcher: ok });
  assert.ok(r.ok && r.images.length === 2 && r.tokensOut === 300);
  assert.equal(seen!.url, "https://api.openai.com/v1/images/generations");
  assert.equal(seen!.auth, "Bearer sk-test");
  await postImages({ ...CALL, mode: "edit", refs: [{ type: "image/png", data: PNG }] }, "sk-test", { fetcher: ok, base: "https://proxy.example/v1/" });
  assert.equal(seen!.url, "https://proxy.example/v1/images/edits");

  const no = await postImages(CALL, undefined, { fetcher: ok });
  assert.ok(!no.ok && no.status === 503, "no key: nothing is sent");
  const quota: typeof fetch = async () => new Response(JSON.stringify({ error: { code: "insufficient_quota", message: "You exceeded your quota" } }), { status: 429 });
  const q = await postImages(CALL, "sk-test", { fetcher: quota });
  assert.ok(!q.ok && /เครดิต/.test(q.error) && !/quota/.test(q.error), "the admin sees our words, not OpenAI's");
  const down: typeof fetch = async () => { throw new Error("ECONNRESET"); };
  const d = await postImages(CALL, "sk-test", { fetcher: down });
  assert.ok(!d.ok && d.status === 0);
  const empty: typeof fetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
  assert.ok(!(await postImages(CALL, "sk-test", { fetcher: empty })).ok, "no picture back");
  const slow: typeof fetch = (_u, init) => new Promise((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
  const s = await postImages(CALL, "sk-test", { fetcher: slow, timeoutMs: 20 });
  assert.ok(!s.ok && s.status === 0, "gives up after the timeout");
});
