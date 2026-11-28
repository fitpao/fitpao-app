import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { AI_SLOTS, AI_STATUS, dailyLimit, type AiStatus } from "@/lib/ai-images";
import { assetUrl, listImages, signedUrls, slotRows, usedToday, getImage } from "@/lib/ai-images-data";
import { imageModel, openAiReady } from "@/lib/openai-images";
import { clearAiSlot } from "@/actions/ai-images";
import { AiGenerator } from "@/components/ai-images/generator";
import { AdminNotice } from "@/components/admin/notice";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatDateTime } from "@/lib/dates";

export const metadata = { title: "สร้างภาพ AI" };
const TABS = [{ key: "", label: "สร้างภาพ" }, { key: "library", label: "คลังภาพ" }, { key: "slots", label: "ภาพในแอป" }];
const FILTERS: { key: AiStatus | "all"; label: string }[] = [{ key: "draft", label: "รออนุมัติ" }, { key: "approved", label: "อนุมัติแล้ว" }, { key: "rejected", label: "ไม่ผ่าน" }, { key: "archived", label: "เก็บเข้ากรุ" }, { key: "all", label: "ทั้งหมด" }];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * สร้างภาพ AI (README 6.48): make pictures with OpenAI from words or a reference picture, keep them in a library,
 * approve each one before it goes anywhere, and put approved pictures in places in the app.
 */
export default async function AiImagesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tab?: string; s?: string; ref?: string }> }) {
  const { admin } = await requireAdmin();
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as string) : "";
  const ready = openAiReady();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="สร้างภาพ AI" description="สร้างหรือแก้ภาพด้วย OpenAI เก็บไว้ในคลัง อนุมัติก่อน แล้วจึงนำไปใส่ในแอป" />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {!ready && (
        <p role="alert" className="rounded-[10px] bg-yellow-soft px-4 py-3 text-[15px]">
          ยังไม่ได้ตั้ง <code className="font-mono text-sm">OPENAI_API_KEY</code> ฝั่งเซิร์ฟเวอร์ จึงยังสร้างภาพไม่ได้ (คลังและการอนุมัติยังใช้ได้) ตั้งที่ Vercel → Project → Settings → Environment Variables แล้ว Redeploy — ดู README 6.48
        </p>
      )}
      <nav aria-label="สร้างภาพ AI" className="flex gap-1 overflow-x-auto rounded-[12px] bg-surface-2 p-1">
        {TABS.map((x) => <Link key={x.key} href={x.key ? `/admin/ai-images?tab=${x.key}` : "/admin/ai-images"} aria-current={tab === x.key ? "page" : undefined} className={`flex-1 rounded-[9px] px-3 py-2 text-center text-sm whitespace-nowrap ${tab === x.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>{x.label}</Link>)}
      </nav>
      {tab === "" && <Make adminId={admin.id} ready={ready} refId={sp.ref} />}
      {tab === "library" && <Library filter={FILTERS.some((f) => f.key === sp.s) ? (sp.s as AiStatus | "all") : "draft"} />}
      {tab === "slots" && <Slots />}
    </div>
  );
}

async function Make({ adminId, ready, refId }: { adminId: string; ready: boolean; refId?: string }) {
  const [used, recent] = await Promise.all([usedToday(adminId), listImages("draft", 8)]);
  // "แก้ภาพนี้" from the library: start the edit with that picture as the reference
  const start = refId && UUID.test(refId) ? await getImage(refId) : null;
  const urls = await signedUrls([...recent.map((r) => r.path), ...(start ? [start.path] : [])]);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className={ready ? "" : "pointer-events-none opacity-60"} aria-disabled={!ready}>
        <AiGenerator adminId={adminId} model={imageModel()} used={used} limit={dailyLimit(process.env.AI_IMAGE_DAILY_LIMIT)}
          startRef={start ? { path: start.path, preview: urls[start.path] ?? "", title: start.title ?? "ภาพจากคลัง" } : null} />
      </div>
      <Panel>
        <PanelHeader title="รออนุมัติล่าสุด" action={<Link href="/admin/ai-images?tab=library" className="text-sm font-medium text-brand-ink">ดูคลัง</Link>} />
        {recent.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">ยังไม่มีภาพรออนุมัติ</p> : (
          <ul className="grid grid-cols-3 gap-2 p-3 lg:grid-cols-2">
            {recent.map((r) => <li key={r.id}><Thumb id={r.id} src={urls[r.path]} title={r.title ?? r.prompt} /></li>)}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Thumb({ id, src, title, status }: { id: string; src?: string | null; title: string; status?: AiStatus }) {
  return (
    <Link href={`/admin/ai-images/${id}`} className="group flex flex-col gap-1.5">
      <span className="relative block aspect-square overflow-hidden rounded-[10px] border border-line bg-[conic-gradient(#eef2f8_25%,#fff_0_50%,#eef2f8_0_75%,#fff_0)] bg-[length:16px_16px]">
        {src ? <img src={src} alt={title} loading="lazy" className="size-full object-contain transition group-hover:scale-[1.02]" /> : <span className="grid size-full place-items-center text-xs text-muted">ไม่มีไฟล์</span>}
        {status && <span className="absolute top-1.5 left-1.5"><Badge tone={AI_STATUS[status].tone === "neutral" ? "neutral" : AI_STATUS[status].tone}>{AI_STATUS[status].label}</Badge></span>}
      </span>
      <span className="line-clamp-2 text-xs text-muted">{title}</span>
    </Link>
  );
}

async function Library({ filter }: { filter: AiStatus | "all" }) {
  const rows = await listImages(filter, 120);
  const urls = await signedUrls(rows.filter((r) => r.status !== "approved").map((r) => r.path));
  return (
    <section className="flex flex-col gap-3" aria-label="คลังภาพ">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => <Link key={f.key} href={`/admin/ai-images?tab=library&s=${f.key}`} aria-current={filter === f.key ? "page" : undefined} className={`rounded-full border px-3 py-1.5 text-sm ${filter === f.key ? "border-navy bg-navy text-white" : "border-line bg-surface"}`}>{f.label}</Link>)}
      </div>
      {rows.length === 0 ? <EmptyState title="ยังไม่มีภาพในหมวดนี้" body="สร้างภาพใหม่ที่แท็บ “สร้างภาพ”" /> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
          {rows.map((r) => (
            <li key={r.id}>
              <Thumb id={r.id} status={r.status} src={r.status === "approved" ? assetUrl(r.public_path) : urls[r.path]} title={r.title ?? r.prompt} />
              <span className="mt-0.5 block text-[11px] text-muted">{formatDateTime(r.created_at)} · {r.kind === "edit" ? "แก้ภาพ" : "สร้าง"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Slots() {
  const rows = await slotRows();
  return (
    <section className="flex flex-col gap-3" aria-label="ภาพในแอป">
      <p className="text-[15px] text-muted">ตำแหน่งที่ยังไม่ได้ใส่ภาพ แอปจะใช้ภาพเดิมของตัวเอง ใส่ภาพได้จากหน้าภาพที่อนุมัติแล้ว</p>
      <ul className="grid gap-3 md:grid-cols-2">
        {AI_SLOTS.map((s) => {
          const r = rows.find((x) => x.slot === s.slot);
          return (
            <li key={s.slot}>
              <Panel className="flex items-center gap-3 p-3">
                <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-surface-2">
                  {r ? <img src={assetUrl(r.public_path)!} alt={r.alt} className="size-full object-contain" /> : <span className="px-1 text-center text-[11px] text-muted">ภาพเดิมของแอป</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{s.label}</span>
                  <span className="block text-xs text-muted">{s.hint}{r ? ` · เปลี่ยน ${formatDateTime(r.updated_at)}` : ""}</span>
                  {r && <Link href={`/admin/ai-images/${r.image_id}`} className="text-xs font-medium text-brand-ink">ดูภาพ</Link>}
                </span>
                {r && (
                  <form action={clearAiSlot}>
                    <input type="hidden" name="slot" value={s.slot} />
                    <input type="hidden" name="back" value="slots" />
                    <SubmitButton size="sm" variant="secondary">เอาออก</SubmitButton>
                  </form>
                )}
              </Panel>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
