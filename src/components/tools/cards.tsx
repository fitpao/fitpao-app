"use client";

// เครื่องมือเทรนเนอร์: a profile card for social posts and a business card (front/back, A4 print sheet).
// Drawn on a canvas so they save as PNG. The QR opens the trainer's coach page (/coach/{id}): photo, checked
// certificates and reviews, with buttons to sign up with their invite code or book at the gym. The photo picked here
// stays in this browser tab (never uploaded).
import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Printer, Trash2 } from "lucide-react";
import qrcode from "qrcode-generator";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { LOGO } from "@/lib/brand-assets";

const HEAD = '"Barlow", "Kanit", sans-serif';
const TEXT = '"Barlow", "Kanit", sans-serif';
async function fontsReady() {
  try {
    await Promise.all([`800 60px ${HEAD}`, `700 60px ${HEAD}`, `600 40px ${HEAD}`, `400 30px ${TEXT}`, `600 30px ${TEXT}`].map((f) => document.fonts.load(f, "กขabc")));
  } catch {
    /* fonts not reachable: the system Thai font draws */
  }
}
type Seg = { segment(s: string): Iterable<{ segment: string }> };
const SEG: Seg | null = (() => {
  try {
    const S = (Intl as unknown as { Segmenter?: new (l: string, o: object) => Seg }).Segmenter;
    return S ? new S("th", { granularity: "word" }) : null;
  } catch {
    return null;
  }
})();
/** Thai has no spaces between words: break lines at word boundaries */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines = 99) {
  const parts = (SEG ? Array.from(SEG.segment(text), (s) => s.segment) : Array.from(text)).flatMap((s) => s.split(/(\n)/).filter(Boolean));
  const lines: string[] = [];
  let cur = "";
  for (const p of parts) {
    if (p === "\n") {
      lines.push(cur.trim());
      cur = "";
      continue;
    }
    if (cur && ctx.measureText(cur + p).width > max) {
      lines.push(cur.trim());
      cur = p.trimStart();
    } else cur += p;
  }
  if (cur.trim()) lines.push(cur.trim());
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last && ctx.measureText(last + "…").width > max) last = last.slice(0, -1);
    keep[maxLines - 1] = last + "…";
    return keep;
  }
  return lines;
}
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}
/** the largest size (≤ size) at which `text` fits in `max` */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number, family = HEAD) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 18 && ctx.measureText(text).width > max) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}
/** a real, scannable QR of `url` on a white tile (4-module quiet zone, error correction M) */
function drawQr(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, size: number) {
  ctx.fillStyle = "#ffffff";
  rrect(ctx, x, y, size, size, size * 0.06);
  ctx.fill();
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount(), cell = size / (n + 8);
  ctx.fillStyle = "#17172b";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(x + cell * (4 + c), y + cell * (4 + r), cell + 0.5, cell + 0.5);
}
function drawPhoto(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, initial: string, cx: number, cy: number, r: number, ring: string, fill: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (img) {
    ctx.clip();
    const s = Math.max((2 * r) / img.width, (2 * r) / img.height);
    ctx.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(r * 0.95)}px ${HEAD}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, cx, cy + r * 0.06);
  }
  ctx.restore();
  ctx.lineWidth = Math.max(6, r * 0.06);
  ctx.strokeStyle = ring;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
}
const initialOf = (name: string) => [...name.replace(/^โค้ช/, "").trim()].find((ch) => !"เแโใไ ".includes(ch)) ?? "?";

const THEMES = {
  // 6.62 FitPao palette (the keys stay: they are only this page's state)
  navy: { label: "ม่วงเข้ม", bg: ["#5a35d6", "#24114e"], ink: "#ffffff", sub: "rgba(255,255,255,0.78)", accent: "#c7f36b", chip: "rgba(255,255,255,0.14)", panel: "#ffffff", panelInk: "#17172b", panelSub: "#625d78", photo: "#c7f36b" },
  orange: { label: "ม่วงสด", bg: ["#8d6af2", "#5030b5"], ink: "#ffffff", sub: "rgba(255,255,255,0.88)", accent: "#c7f36b", chip: "rgba(255,255,255,0.2)", panel: "#321574", panelInk: "#ffffff", panelSub: "rgba(255,255,255,0.75)", photo: "#321574" },
  light: { label: "ขาว", bg: ["#ffffff", "#efe9ff"], ink: "#17172b", sub: "#625d78", accent: "#7047eb", chip: "#e7e0f7", panel: "#321574", panelInk: "#ffffff", panelSub: "rgba(255,255,255,0.75)", photo: "#5030b5" },
} as const;
type ThemeKey = keyof typeof THEMES;
type Theme = (typeof THEMES)[ThemeKey];
function background(ctx: CanvasRenderingContext2D, W: number, H: number, t: Theme) {
  const g = ctx.createLinearGradient(0, 0, W * 0.6, H);
  g.addColorStop(0, t.bg[0]);
  g.addColorStop(1, t.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = t.ink === "#ffffff" ? "rgba(255,255,255,0.07)" : "rgba(50,21,116,0.05)";
  ctx.beginPath(); ctx.arc(W * 0.92, H * 0.08, W * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(W * 0.02, H * 0.62, W * 0.2, 0, Math.PI * 2); ctx.fill();
}
/** the FitPao wordmarks (the approved raster), loaded once before drawing; white for dark card areas */
const LOGOS: { color: HTMLImageElement | null; white: HTMLImageElement | null } = { color: null, white: null };
async function loadLogos() {
  if (LOGOS.color && LOGOS.white) return;
  const load = async (src: string) => {
    const i = new Image();
    i.src = src;
    try { await i.decode(); return i; } catch { return null; }
  };
  const [color, white] = await Promise.all([load(LOGO.wordmark), load(LOGO.wordmarkWhite)]);
  LOGOS.color = color;
  LOGOS.white = white;
}
/** the brand mark, small and quiet: the FitPao wordmark picture (falls back to the name as text if it couldn't load) */
function brand(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left") {
  const light = color.startsWith("#fff") || color.startsWith("rgba(255");
  const logo = light ? LOGOS.white : LOGOS.color;
  if (logo) {
    const h = size * 1.05;
    const w = h * LOGO.wordmarkRatio;
    const left = align === "right" || align === "end" ? x - w : align === "center" ? x - w / 2 : x;
    ctx.drawImage(logo, left, y - h * 0.86, w, h);
    return;
  }
  ctx.font = `italic 700 ${size}px ${HEAD}`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = color;
  ctx.fillText("FitPao", x, y);
  const w = ctx.measureText("FitPao").width;
  ctx.fillStyle = "#c7f36b";
  ctx.beginPath();
  ctx.arc(align === "right" ? x + size * 0.32 : x + w + size * 0.32, y - size * 0.12, size * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

interface CardData {
  name: string; title: string; headline: string; specialties: string[]; certs: string; line: string; phone: string; email: string;
  /** the coach's rank label (Bronze…Platinum) when they choose to show it */ rank: string | null;
  /** where the QR leads: the trainer's coach page (sign up with their code or book from there) */ qrUrl: string;
}
const SIZES = { post: { label: "โพสต์ 4:5", w: 1080, h: 1350 }, square: { label: "สี่เหลี่ยม 1:1", w: 1080, h: 1080 }, story: { label: "สตอรี่ 9:16", w: 1080, h: 1920 } } as const;
type SizeKey = keyof typeof SIZES;

function drawProfile(ctx: CanvasRenderingContext2D, W: number, H: number, d: CardData, t: Theme, img: HTMLImageElement | null) {
  background(ctx, W, H, t);
  const pad = 64;
  brand(ctx, pad, 96, 40, t.sub);
  if (d.rank) {
    ctx.font = `700 28px ${HEAD}`;
    const label = `${d.rank.toUpperCase()} COACH`;
    const w = ctx.measureText(label).width + 48;
    ctx.fillStyle = t.accent;
    rrect(ctx, W - pad - w, 56, w, 52, 26);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, W - pad - w / 2, 83);
  }
  // bottom panel: QR + how to book
  const panelH = H > 1500 ? 330 : 270;
  const panelY = H - pad - panelH;
  ctx.fillStyle = t.panel;
  rrect(ctx, pad, panelY, W - pad * 2, panelH, 40);
  ctx.fill();
  const q = panelH - 70;
  drawQr(ctx, d.qrUrl, pad + 35, panelY + 35, q);
  const tx = pad + 35 + q + 40, tw = W - pad - 40 - tx;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = t.panelInk;
  ctx.font = `700 40px ${HEAD}`;
  const head = wrap(ctx, ctx.measureText("สแกนเพื่อเริ่มเทรนกับฉัน").width <= tw ? "สแกนเพื่อเริ่มเทรนกับฉัน" : "สแกนเพื่อ\nเริ่มเทรนกับฉัน", tw, 2);
  let py = panelY + 35 + 44;
  head.forEach((l) => { ctx.fillText(l, tx, py); py += 52; });
  ctx.font = `400 30px ${TEXT}`;
  ctx.fillStyle = t.panelSub;
  py += 8;
  [d.line ? `LINE: ${d.line}` : "", "โปรแกรม อาหาร ตรวจฟอร์ม แชท ครบในแอปฟิตเป้า"].filter(Boolean).forEach((l) => {
    wrap(ctx, l, tw, 2).forEach((x) => { ctx.fillText(x, tx, py); py += 40; });
  });
  // the body, sized to fit between the brand row and the panel
  const top = 140, avail = panelY - 40 - top;
  const plan = (r: number, headLines: number, certs: boolean) => {
    ctx.font = `400 40px ${TEXT}`;
    const hl = d.headline ? wrap(ctx, d.headline, W - pad * 2 - 40, headLines) : [];
    ctx.font = `400 30px ${TEXT}`;
    const cl = certs && d.certs ? wrap(ctx, `✓ ${d.certs}`, W - pad * 2, 2) : [];
    const h = r * 2 + 36 + 100 + (d.title ? 56 : 0) + (hl.length ? hl.length * 54 + 20 : 0) + (d.specialties.length ? 88 : 0) + cl.length * 42;
    return { r, hl, cl, h };
  };
  const tries = [plan(H > 1500 ? 220 : 175, H > 1500 ? 4 : 3, true), plan(150, 3, true), plan(140, 2, false), plan(110, 2, false), plan(96, 1, false)];
  const p = tries.find((x) => x.h <= avail) ?? tries[tries.length - 1];
  let y = top + Math.max(0, (avail - p.h) / 2);
  const cx = W / 2;
  drawPhoto(ctx, img, initialOf(d.name), cx, y + p.r, p.r, t.ink === "#ffffff" ? "#ffffff" : t.accent, t.photo);
  y += p.r * 2 + 36;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = t.ink;
  fit(ctx, d.name, 800, 84, W - pad * 2);
  ctx.fillText(d.name, cx, y + 80);
  y += 100;
  if (d.title) {
    fit(ctx, d.title, 600, 38, W - pad * 2);
    ctx.fillStyle = t.ink === "#ffffff" ? t.ink : t.accent;
    ctx.fillText(d.title, cx, y + 40);
    y += 56;
  }
  if (p.hl.length) {
    ctx.font = `400 40px ${TEXT}`;
    ctx.fillStyle = t.sub;
    y += 12;
    p.hl.forEach((l) => { ctx.fillText(l, cx, y + 40); y += 54; });
    y += 8;
  }
  if (d.specialties.length) {
    ctx.font = `600 30px ${HEAD}`;
    const pills = d.specialties.slice(0, 3).map((s) => ({ s, w: ctx.measureText(s).width + 52 }));
    const total = pills.reduce((a, b) => a + b.w, 0) + (pills.length - 1) * 14;
    let x = cx - total / 2;
    y += 14;
    pills.forEach(({ s, w }) => {
      ctx.fillStyle = t.chip;
      rrect(ctx, x, y, w, 58, 29);
      ctx.fill();
      ctx.fillStyle = t.ink;
      ctx.textBaseline = "middle";
      ctx.fillText(s, x + w / 2, y + 30);
      x += w + 14;
    });
    ctx.textBaseline = "alphabetic";
    y += 74;
  }
  if (p.cl.length) {
    ctx.font = `400 30px ${TEXT}`;
    ctx.fillStyle = t.sub;
    p.cl.forEach((l) => { ctx.fillText(l, cx, y + 32); y += 42; });
  }
}

// business card: 90 × 55 mm at 300 dpi
const BC = { w: 1063, h: 650 };
function drawCardFront(ctx: CanvasRenderingContext2D, d: CardData, t: Theme, img: HTMLImageElement | null) {
  const { w: W, h: H } = BC;
  background(ctx, W, H, t);
  const x = 70, right = 740;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = t.ink;
  fit(ctx, d.name, 800, 66, right - x - 20);
  ctx.fillText(d.name, x, 150);
  ctx.fillStyle = t.ink === "#ffffff" ? t.sub : t.accent;
  fit(ctx, d.title, 600, 32, right - x - 20);
  ctx.fillText(d.title, x, 200);
  if (d.certs) {
    ctx.font = `400 25px ${TEXT}`;
    ctx.fillStyle = t.sub;
    wrap(ctx, d.certs, right - x - 20, 2).forEach((l, i) => ctx.fillText(l, x, 244 + i * 34));
  }
  ctx.fillStyle = t.accent;
  rrect(ctx, x, 312, 90, 8, 4);
  ctx.fill();
  const rows = [["โทร", d.phone], ["LINE", d.line], ["อีเมล", d.email]].filter(([, v]) => v);
  rows.forEach(([k, v], i) => {
    const yy = 392 + i * 58;
    ctx.font = `600 24px ${HEAD}`;
    ctx.fillStyle = t.sub;
    ctx.fillText(k, x, yy);
    ctx.font = `600 30px ${TEXT}`;
    ctx.fillStyle = t.ink;
    fit(ctx, v, 600, 30, right - x - 110, TEXT);
    ctx.fillText(v, x + 100, yy);
  });
  drawPhoto(ctx, img, initialOf(d.name), 880, 250, 128, t.ink === "#ffffff" ? "#ffffff" : t.accent, t.photo);
  brand(ctx, W - 70, H - 60, 34, t.sub, "right");
}
function drawCardBack(ctx: CanvasRenderingContext2D, d: CardData, t: Theme) {
  const { w: W, h: H } = BC;
  ctx.fillStyle = t.panel;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = t.accent;
  ctx.fillRect(0, H - 22, W, 22);
  drawQr(ctx, d.qrUrl, 80, 135, 340);
  const tx = 480, tw = W - tx - 70;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = t.panelInk;
  ctx.font = `700 42px ${HEAD}`;
  let y = 210;
  wrap(ctx, "สแกนเพื่อ\nเริ่มเทรนกับฉัน\nในแอปฟิตเป้า", tw, 3).forEach((l) => { ctx.fillText(l, tx, y); y += 56; });
  if (d.specialties.length) {
    ctx.font = `400 28px ${TEXT}`;
    ctx.fillStyle = t.panelSub;
    y += 10;
    wrap(ctx, d.specialties.slice(0, 4).join(" · "), tw, 2).forEach((l) => { ctx.fillText(l, tx, y); y += 40; });
  }
  brand(ctx, tx, H - 80, 40, t.panelInk);
}

/** draw with fresh fonts and the photo, then hand back a PNG data URL */
async function render(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, img: HTMLImageElement | null) => void, photo: string | null) {
  await Promise.all([fontsReady(), loadLogos()]);
  let img: HTMLImageElement | null = null;
  if (photo) {
    img = new Image();
    img.src = photo;
    try {
      await img.decode();
    } catch {
      img = null;
    }
  }
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  draw(ctx, img);
  return cv.toDataURL("image/png");
}
const dataUrlBlob = async (url: string) => (await fetch(url)).blob();

/** save a PNG with the browser's normal download (on phones a long-press on the picture works too) */
async function saveFile(filename: string, url: string) {
  const href = URL.createObjectURL(await dataUrlBlob(url));
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 5000);
}

// one photo for both makers in this visit (not stored anywhere)
let PHOTO: string | null = null;
function PhotoPicker({ photo, set }: { photo: string | null; set: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-3">
      {photo ? <img src={photo} alt="รูปที่เลือก" className="size-14 rounded-full object-cover" /> : <span className="grid size-14 place-items-center rounded-full bg-surface-2 text-muted"><ImagePlus size={22} aria-hidden /></span>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => ref.current?.click()}>{photo ? "เปลี่ยนรูป" : "ใส่รูปของคุณ"}</Button>
        {photo && <Button type="button" size="sm" variant="ghost" onClick={() => { PHOTO = null; set(null); }}><Trash2 size={15} aria-hidden /> เอารูปออก</Button>}
      </div>
      <input ref={ref} type="file" accept="image/*" className="hidden" aria-label="เลือกรูปโปรไฟล์" onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const r = new FileReader();
        r.onload = () => { PHOTO = String(r.result); set(PHOTO); };
        r.readAsDataURL(file);
        e.target.value = "";
      }} />
    </div>
  );
}
function ThemePicker({ value, set }: { value: ThemeKey; set: (v: ThemeKey) => void }) {
  return (
    <div className="flex gap-2" role="radiogroup" aria-label="สี">
      {(Object.keys(THEMES) as ThemeKey[]).map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => set(k)}
          className={`flex items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-sm ${value === k ? "border-navy ring-2 ring-navy/20" : "border-line"}`}>
          <span className="size-6 rounded-full border border-line" style={{ background: `linear-gradient(135deg, ${THEMES[k].bg[0]}, ${THEMES[k].bg[1]})` }} />{THEMES[k].label}
        </button>
      ))}
    </div>
  );
}
/** what the trainer's account already knows, to start the card from */
export interface TrainerCardInfo { name: string; phone: string; email: string; certs: string; specialties: string; headline: string; rank: string; inviteUrl: string | null; coachUrl: string }

function useCardForm(t: TrainerCardInfo) {
  const [name, setName] = useState(t.name);
  const [title, setTitle] = useState("Certified Personal Trainer");
  const [headline, setHeadline] = useState(t.headline || "เทรนให้ถูกฟอร์ม เห็นผลจริง ปลอดภัย");
  const [specs, setSpecs] = useState(t.specialties);
  const [certs, setCerts] = useState(t.certs);
  const [line, setLine] = useState("");
  const [phone, setPhone] = useState(t.phone);
  const [email, setEmail] = useState(t.email);
  const [showRank, setShowRank] = useState(true);
  const [theme, setTheme] = useState<ThemeKey>("navy");
  const [photo, setPhoto] = useState<string | null>(PHOTO);
  const data: CardData = {
    name: name.trim() || t.name || "โค้ช", title: title.trim(), headline: headline.trim(),
    specialties: specs.split(/[,·\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 3),
    certs: certs.trim(), line: line.trim(), phone: phone.trim(), email: email.trim(),
    rank: showRank ? t.rank : null, qrUrl: t.coachUrl,
  };
  return { t, data, theme, setTheme, photo, setPhoto, fields: { name, setName, title, setTitle, headline, setHeadline, specs, setSpecs, certs, setCerts, line, setLine, phone, setPhone, email, setEmail, showRank, setShowRank } };
}
type CardForm = ReturnType<typeof useCardForm>;
const slug = (s: string) => s.replace(/\s+/g, "-").replace(/[^\p{L}\p{N}-]/gu, "").slice(0, 40) || "fitpao";

function SaveButtons({ files }: { files: { label: string; name: string; url: string | null }[] }) {
  const [msg, setMsg] = useState("");
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex flex-wrap justify-center gap-2">
        {files.map((f) => (
          <Button key={f.name} type="button" disabled={!f.url} onClick={async () => {
            await saveFile(f.name, f.url!);
            setMsg("กำลังดาวน์โหลด ถ้าไม่ขึ้น กดค้างที่รูปเพื่อบันทึก");
          }}><Download size={18} aria-hidden /> {f.label}</Button>
        ))}
      </div>
      <p role="status" className="text-center text-xs text-muted">{msg}</p>
    </div>
  );
}
function QrNote({ url, invite }: { url: string; invite: string | null }) {
  return (
    <div className="flex flex-col gap-1 text-xs text-muted">
      <p className="break-all">QR พาไปที่หน้าโค้ชของคุณ ({url}) ลูกค้าเห็นรูป ใบรับรองที่ตรวจแล้ว และรีวิว แล้วกดสมัครด้วยรหัสเชิญของคุณหรือนัดเทรนที่ยิมได้</p>
      <a href={url} target="_blank" rel="noopener noreferrer" className="self-start font-medium text-brand-ink hover:underline">เปิดหน้าที่ QR พาไป</a>
      {!invite && <p role="alert" className="rounded-md bg-yellow-soft px-3 py-2 text-sm text-ink">บัญชีนี้ยังไม่มีรหัสเชิญ ลูกค้าสมัครจากหน้าโค้ชแล้วยังไม่ผูกกับคุณ ติดต่อผู้ดูแลให้ออกรหัสเชิญก่อน</p>}
    </div>
  );
}
function CommonFields({ f, withHeadline }: { f: CardForm; withHeadline: boolean }) {
  const x = f.fields;
  return (
    <>
      <PhotoPicker photo={f.photo} set={f.setPhoto} />
      <Label>ชื่อที่แสดง<Input value={x.name} onChange={(e) => x.setName(e.target.value)} maxLength={40} /></Label>
      <Label>ตำแหน่ง<Input value={x.title} onChange={(e) => x.setTitle(e.target.value)} maxLength={40} /></Label>
      {withHeadline && <Label hint="1–2 ประโยค">ข้อความแนะนำตัว<Input value={x.headline} onChange={(e) => x.setHeadline(e.target.value)} maxLength={90} /></Label>}
      <Label hint="คั่นด้วย ·">ใบรับรอง<Input value={x.certs} onChange={(e) => x.setCerts(e.target.value)} maxLength={120} /></Label>
      <Label hint="คั่นด้วยจุลภาค แสดง 3 อย่างแรก">ความเชี่ยวชาญ<Input value={x.specs} onChange={(e) => x.setSpecs(e.target.value)} maxLength={120} placeholder="ลดไขมัน, เพิ่มกล้าม, มือใหม่" /></Label>
      <div>
        <p className="mb-1.5 text-sm font-medium">สี</p>
        <ThemePicker value={f.theme} set={f.setTheme} />
      </div>
    </>
  );
}

export function ProfileCardMaker({ info }: { info: TrainerCardInfo }) {
  const f = useCardForm(info);
  const [size, setSize] = useState<SizeKey>("post");
  const [url, setUrl] = useState<string | null>(null);
  const S = SIZES[size];
  const key = JSON.stringify([f.data, f.theme, size, f.photo?.length]);
  useEffect(() => {
    let live = true;
    const tm = window.setTimeout(() => {
      render(S.w, S.h, (ctx, img) => drawProfile(ctx, S.w, S.h, f.data, THEMES[f.theme], img), f.photo).then((u) => live && setUrl(u));
    }, 120);
    return () => { live = false; window.clearTimeout(tm); };
    // redraw when anything on the card changes (key covers data, theme, size and photo)
  }, [key]);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex flex-col items-center gap-3 lg:sticky lg:top-6">
        <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-line bg-surface-2 shadow-sm" style={{ aspectRatio: `${S.w} / ${S.h}` }}>
          {url ? <img src={url} alt={`โปรไฟล์การ์ดของ ${f.data.name}`} className="size-full object-contain" /> : <div className="grid size-full place-items-center text-sm text-muted">กำลังวาด…</div>}
        </div>
        <div className="flex flex-wrap justify-center gap-2" role="radiogroup" aria-label="ขนาด">
          {(Object.keys(SIZES) as SizeKey[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={size === k} onClick={() => setSize(k)} className={`rounded-full border px-3 py-1.5 text-sm ${size === k ? "border-navy bg-navy text-white" : "border-line"}`}>{SIZES[k].label}</button>
          ))}
        </div>
        <SaveButtons files={[{ label: `บันทึกรูป PNG (${S.w}×${S.h})`, name: `profile-${slug(f.data.name)}-${size}.png`, url }]} />
      </div>
      <div className="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
        <CommonFields f={f} withHeadline />
        <Label hint="ไม่ใส่ก็ได้">LINE ID<Input value={f.fields.line} onChange={(e) => f.fields.setLine(e.target.value)} maxLength={30} placeholder="@yourline" /></Label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.fields.showRank} onChange={(e) => f.fields.setShowRank(e.target.checked)} />แสดงระดับโค้ช ({info.rank})</label>
        <QrNote url={info.coachUrl} invite={info.inviteUrl} />
      </div>
    </div>
  );
}

export function BusinessCardMaker({ info }: { info: TrainerCardInfo }) {
  const f = useCardForm(info);
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const key = JSON.stringify([f.data, f.theme, f.photo?.length]);
  useEffect(() => {
    let live = true;
    const tm = window.setTimeout(async () => {
      const a = await render(BC.w, BC.h, (ctx, img) => drawCardFront(ctx, f.data, THEMES[f.theme], img), f.photo);
      const b = await render(BC.w, BC.h, (ctx) => drawCardBack(ctx, f.data, THEMES[f.theme]), null);
      if (live) { setFront(a); setBack(b); }
    }, 120);
    return () => { live = false; window.clearTimeout(tm); };
  }, [key]);
  const x = f.fields;
  const sheet = (src: string | null, label: string, last: boolean) => (
    <div className={`grid ${last ? "" : "print-break"}`} style={{ gridTemplateColumns: "90mm 90mm", gridAutoRows: "55mm", justifyContent: "center" }} aria-label={label}>
      {Array.from({ length: 10 }, (_, i) => src && <img key={i} src={src} alt="" style={{ width: "90mm", height: "55mm" }} className="outline outline-[0.2mm] outline-[#d6cdee]" />)}
    </div>
  );
  return (
    <>
      <div className="no-print grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex flex-col items-center gap-3 lg:sticky lg:top-6">
          {([["ด้านหน้า", front], ["ด้านหลัง", back]] as const).map(([label, src]) => (
            <figure key={label} className="w-full max-w-[480px]">
              <div className="overflow-hidden rounded-xl shadow-[0_8px_24px_rgba(23,23,43,0.18)]" style={{ aspectRatio: `${BC.w} / ${BC.h}` }}>
                {src ? <img src={src} alt={`นามบัตร${label}`} className="size-full" /> : <div className="grid size-full place-items-center bg-surface-2 text-sm text-muted">กำลังวาด…</div>}
              </div>
              <figcaption className="mt-1.5 text-center text-xs text-muted">{label}</figcaption>
            </figure>
          ))}
          <SaveButtons files={[{ label: "ด้านหน้า PNG", name: `card-front-${slug(f.data.name)}.png`, url: front }, { label: "ด้านหลัง PNG", name: `card-back-${slug(f.data.name)}.png`, url: back }]} />
          <Button type="button" variant="secondary" disabled={!front || !back} onClick={() => { setPrinting(true); window.setTimeout(() => window.print(), 300); }}><Printer size={18} aria-hidden /> พิมพ์ A4 (10 ใบ หน้า + หลัง)</Button>
          <p className="text-center text-xs text-muted">{printing ? "เลือกกระดาษ A4 ขนาดจริง 100% ไม่ย่อให้พอดีหน้า · " : ""}พิมพ์เอง: แผ่นแรกด้านหน้า แผ่นที่สองด้านหลัง แล้วตัดตามเส้น</p>
        </div>
        <div className="flex flex-col gap-4 rounded-[14px] border border-line bg-surface p-4">
          <CommonFields f={f} withHeadline={false} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Label>โทร<Input value={x.phone} onChange={(e) => x.setPhone(e.target.value)} maxLength={20} inputMode="tel" /></Label>
            <Label>LINE ID<Input value={x.line} onChange={(e) => x.setLine(e.target.value)} maxLength={30} placeholder="@yourline" /></Label>
          </div>
          <Label>อีเมล<Input value={x.email} onChange={(e) => x.setEmail(e.target.value)} maxLength={60} inputMode="email" /></Label>
          <QrNote url={info.coachUrl} invite={info.inviteUrl} />
        </div>
      </div>
      <div className="print-only">
        {sheet(front, "แผ่นด้านหน้า", false)}
        {sheet(back, "แผ่นด้านหลัง", true)}
      </div>
    </>
  );
}
