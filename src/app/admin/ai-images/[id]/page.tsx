import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Wand2 } from "lucide-react";
import { requireAdmin } from "@/lib/admin";
import { AI_MODELS, AI_QUALITY, AI_SLOTS, AI_STATUS, AI_BACKGROUND } from "@/lib/ai-images";
import { assetUrl, getImage, signedUrls, slotRows } from "@/lib/ai-images-data";
import { openCampaigns, today } from "@/lib/promo-data";
import { approveAiImage, archiveAiImage, clearAiSlot, deleteAiImage, rejectAiImage, restoreAiImage, setAiSlot, useAsCampaignBanner } from "@/actions/ai-images";
import { AdminNotice } from "@/components/admin/notice";
import { BackArrow } from "@/components/ui/back-arrow";
import { Badge, Panel, PanelHeader } from "@/components/ui/misc";
import { Input, Label, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { buttonClass } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";

export const metadata = { title: "ภาพ AI" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHECKER = "bg-[conic-gradient(#f3effe_25%,#fff_0_50%,#f3effe_0_75%,#fff_0)] bg-[length:20px_20px]";

/** one picture: preview it as it would look in the app, then approve, reject, put it in a place, or edit it again */
export default async function AiImagePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { db } = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const img = await getImage(id);
  if (!img) notFound();
  const [urls, slots, camps, people] = await Promise.all([
    signedUrls([img.path, ...img.ref_paths]),
    slotRows(),
    img.status === "approved" ? openCampaigns({ all: true }) : Promise.resolve([]),
    db.from("profiles").select("id, full_name").in("id", [img.created_by, img.decided_by].filter(Boolean) as string[]),
  ]);
  const name = (uid: string | null) => people.data?.find((p) => p.id === uid)?.full_name ?? "—";
  const src = img.status === "approved" ? assetUrl(img.public_path)! : urls[img.path];
  const mine = slots.filter((s) => s.image_id === id);
  const st = AI_STATUS[img.status];
  const t = today();
  const label = (list: readonly { id: string; label: string }[], v: string) => list.find((x) => x.id === v)?.label ?? v;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <BackArrow fallback="/admin/ai-images?tab=library" />
        <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold">{img.title || "ภาพ AI"}</h1>
        <Badge tone={st.tone === "neutral" ? "neutral" : st.tone}>{st.label}</Badge>
      </div>
      <AdminNotice ok={sp.ok} error={sp.error} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* preview: the picture itself, then how it sits in the app */}
        <div className="flex flex-col gap-4">
          <Panel className="overflow-hidden">
            <div className={`grid min-h-64 place-items-center p-3 ${CHECKER}`}>
              {src ? <img src={src} alt={img.title ?? img.prompt} className="max-h-[70dvh] w-auto max-w-full rounded-[8px] object-contain" /> : <p className="text-sm text-muted">เปิดไฟล์ไม่ได้</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 text-sm">
              {src && <a href={src} download={`fitpao-${id.slice(0, 8)}.webp`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}><Download size={15} aria-hidden />ดาวน์โหลด</a>}
              <Link href={`/admin/ai-images?ref=${id}`} className={buttonClass("secondary", "sm")}><Wand2 size={15} aria-hidden />แก้ภาพนี้</Link>
              <span className="ml-auto text-xs text-muted">{img.width && img.height ? `${img.width}×${img.height}` : img.size} · {img.bytes ? `${Math.round(img.bytes / 1024)} KB` : ""}</span>
            </div>
          </Panel>

          {src && (
            <Panel>
              <PanelHeader title="ตัวอย่างในแอป" />
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                {/* as a service card on the client home (the 7-Eleven-sized card) */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted">การ์ดบริการหน้าแรก</span>
                  <div className="flex w-32 flex-col items-center gap-1 rounded-[20px] border border-line bg-surface px-1.5 pt-3 pb-2.5 text-center shadow-[var(--shadow-card)]">
                    <span className="grid size-[52px] place-items-center rounded-full bg-[linear-gradient(150deg,#f6f2ff,#e2d8ff)]"><img src={src} alt="" className="size-[38px] object-contain" /></span>
                    <span className="font-display text-[15px] leading-tight font-bold text-brand-ink">เทรนออนไลน์</span>
                    <span className="text-[12.5px] font-semibold">วันนี้ทำแล้ว 1/3</span>
                  </div>
                </div>
                {/* as the banner under the greeting */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted">แบนเนอร์หน้าแรก / แคมเปญ</span>
                  <div className="overflow-hidden rounded-[16px] border border-line">
                    <img src={src} alt="" className="aspect-[3/2] w-full object-cover" />
                  </div>
                </div>
                {/* on the navy header (logo-like pictures) and on white */}
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="text-xs text-muted">บนพื้นกรม และพื้นขาว</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="hero grid h-28 place-items-center rounded-[14px]"><img src={src} alt="" className="max-h-20 object-contain" /></div>
                    <div className="grid h-28 place-items-center rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]"><img src={src} alt="" className="max-h-20 object-contain" /></div>
                  </div>
                </div>
              </div>
            </Panel>
          )}
        </div>

        {/* the decision, then where it's used */}
        <div className="flex flex-col gap-4">
          {(img.status === "draft" || img.status === "rejected") && (
            <Panel>
              <PanelHeader title="อนุมัติก่อนใช้งาน" />
              <div className="flex flex-col gap-3 p-4">
                <form action={approveAiImage} className="flex flex-col gap-2">
                  <input type="hidden" name="id" value={id} />
                  <Label htmlFor="ai-title">ชื่อภาพ</Label>
                  <Input id="ai-title" name="title" defaultValue={img.title ?? ""} maxLength={80} placeholder="เช่น ไอคอนเทรนออนไลน์" />
                  <p className="text-xs text-muted">ตรวจแล้วว่าไม่มีตัวหนังสือผิด โลโก้ของคนอื่น หรือหน้าคนที่ไม่ได้รับอนุญาต</p>
                  <SubmitButton variant="success" pendingText="กำลังอนุมัติ…">อนุมัติภาพนี้</SubmitButton>
                </form>
                {img.status === "draft" && (
                  <form action={rejectAiImage} className="flex flex-col gap-2 border-t border-line pt-3">
                    <input type="hidden" name="id" value={id} />
                    <Label htmlFor="ai-reason">เหตุผลที่ไม่ผ่าน (ไม่บังคับ)</Label>
                    <Input id="ai-reason" name="reason" maxLength={300} placeholder="เช่น สีไม่ตรงแบรนด์ มือผิดรูป" />
                    <SubmitButton variant="secondary">ไม่ผ่าน</SubmitButton>
                  </form>
                )}
                {img.status === "rejected" && img.reject_reason && <p className="rounded-[8px] bg-red-soft px-3 py-2 text-sm text-red">ไม่ผ่านเพราะ: {img.reject_reason}</p>}
                <form action={deleteAiImage} className="border-t border-line pt-3">
                  <input type="hidden" name="id" value={id} />
                  <ConfirmButton message="ลบภาพนี้ถาวร? ลบแล้วกู้คืนไม่ได้" className="text-sm font-medium text-red underline">ลบภาพนี้ถาวร</ConfirmButton>
                </form>
              </div>
            </Panel>
          )}

          {img.status === "approved" && (
            <>
              <Panel>
                <PanelHeader title="ใส่ในแอป" />
                <div className="flex flex-col gap-3 p-4">
                  {mine.length > 0 && (
                    <ul className="flex flex-col gap-2">
                      {mine.map((s) => (
                        <li key={s.slot} className="flex items-center justify-between gap-2 rounded-[8px] bg-green-soft px-3 py-2 text-sm">
                          <span>ใช้อยู่ที่ {AI_SLOTS.find((x) => x.slot === s.slot)?.label ?? s.slot}</span>
                          <form action={clearAiSlot}><input type="hidden" name="slot" value={s.slot} /><SubmitButton size="sm" variant="secondary">เอาออก</SubmitButton></form>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form action={setAiSlot} className="flex flex-col gap-2">
                    <input type="hidden" name="id" value={id} />
                    <Label htmlFor="ai-slot">ตำแหน่ง</Label>
                    <Select id="ai-slot" name="slot" required defaultValue="">
                      <option value="" disabled>เลือกตำแหน่ง…</option>
                      {AI_SLOTS.map((s) => <option key={s.slot} value={s.slot}>{s.label} ({s.hint}){slots.some((x) => x.slot === s.slot && x.image_id !== id) ? " · แทนภาพเดิม" : ""}</option>)}
                    </Select>
                    <Label htmlFor="ai-alt">คำอธิบายภาพ (สำหรับโปรแกรมอ่านหน้าจอ)</Label>
                    <Input id="ai-alt" name="alt" maxLength={120} defaultValue={img.title ?? ""} placeholder="ว่าง = ใช้ชื่อภาพ" />
                    <SubmitButton>ใส่ในแอป</SubmitButton>
                  </form>
                </div>
              </Panel>
              {camps.length > 0 && (
                <Panel>
                  <PanelHeader title="ใช้เป็นแบนเนอร์แคมเปญ" />
                  <form action={useAsCampaignBanner} className="flex flex-col gap-2 p-4">
                    <input type="hidden" name="id" value={id} />
                    <Select name="campaign_id" required defaultValue="" aria-label="แคมเปญ">
                      <option value="" disabled>เลือกแคมเปญ…</option>
                      {camps.filter((c) => c.ends_on >= t).map((c) => <option key={c.id} value={c.id}>{c.title}{c.banner_path ? " · แทนแบนเนอร์เดิม" : ""}</option>)}
                    </Select>
                    <SubmitButton variant="secondary">ใช้เป็นแบนเนอร์</SubmitButton>
                  </form>
                </Panel>
              )}
              <form action={archiveAiImage} className="px-1">
                <input type="hidden" name="id" value={id} />
                <ConfirmButton message="เก็บภาพนี้เข้ากรุ? ภาพจะถูกเอาออกจากที่สาธารณะ (ต้องเอาออกจากตำแหน่งในแอปก่อน)" className="text-sm font-medium text-muted underline">เก็บเข้ากรุ</ConfirmButton>
              </form>
            </>
          )}

          {img.status === "archived" && (
            <Panel className="p-4">
              <p className="mb-3 text-sm text-muted">ภาพนี้เก็บเข้ากรุแล้ว ไม่ได้ใช้ที่ไหนในแอป</p>
              <form action={restoreAiImage}><input type="hidden" name="id" value={id} /><SubmitButton variant="secondary">นำกลับมารออนุมัติ</SubmitButton></form>
            </Panel>
          )}
          {img.status === "rejected" && (
            <form action={restoreAiImage} className="px-1"><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="ghost">นำกลับมารออนุมัติ</SubmitButton></form>
          )}

          {/* how it was made */}
          <Panel>
            <PanelHeader title="ข้อมูลภาพ" />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 p-4 text-sm">
              <dt className="text-muted">แบบ</dt><dd>{img.kind === "edit" ? "แก้จากภาพอ้างอิง" : "สร้างจากข้อความ"}</dd>
              <dt className="text-muted">โมเดล</dt><dd>{label(AI_MODELS, img.model)}</dd>
              <dt className="text-muted">ขนาด</dt><dd>{img.size} · {label(AI_QUALITY, img.quality)} · {label(AI_BACKGROUND, img.background)}</dd>
              <dt className="text-muted">สร้างโดย</dt><dd>{name(img.created_by)} · {formatDateTime(img.created_at)}</dd>
              {img.decided_at && <><dt className="text-muted">ตัดสินโดย</dt><dd>{name(img.decided_by)} · {formatDateTime(img.decided_at)}</dd></>}
              {(img.tokens_in || img.tokens_out) ? <><dt className="text-muted">โทเคน</dt><dd className="num">เข้า {img.tokens_in ?? 0} · ออก {img.tokens_out ?? 0}</dd></> : null}
            </dl>
            <div className="border-t border-line px-4 py-3">
              <p className="mb-1 text-xs font-semibold text-muted">คำอธิบายที่ใช้</p>
              <p className="text-sm break-words whitespace-pre-wrap">{img.prompt}</p>
            </div>
            {img.ref_paths.length > 0 && (
              <div className="border-t border-line px-4 py-3">
                <p className="mb-2 text-xs font-semibold text-muted">ภาพอ้างอิง</p>
                <div className="flex flex-wrap gap-2">
                  {img.ref_paths.map((p) => urls[p] ? <img key={p} src={urls[p]} alt="ภาพอ้างอิง" className="size-16 rounded-[8px] border border-line object-cover" /> : <span key={p} className="grid size-16 place-items-center rounded-[8px] border border-line text-[10px] text-muted">ลบแล้ว</span>)}
                </div>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
