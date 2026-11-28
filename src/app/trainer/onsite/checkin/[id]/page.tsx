import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { sessionById } from "@/lib/onsite-data";
import { startCheckin } from "@/actions/onsite";
import { QrSvg } from "@/components/onsite/qr";
import { PageHeader, Panel } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "QR เช็คอิน" };

/** the trainer shows this; the client scans it with their phone camera and confirms in their app */
export default async function CheckinQrPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole("trainer");
  const { id } = await params;
  const s = await sessionById(id);
  if (!s || s.trainer_id !== me.id) notFound();
  const { data } = await createAdminClient().from("onsite_sessions").select("checkin_code, checkin_expires").eq("id", s.id).maybeSingle();
  const live = s.status === "booked" && data?.checkin_code && data.checkin_expires && Date.parse(data.checkin_expires) > Date.now();
  const url = live ? `${siteUrl().replace(/\/$/, "")}/onsite/checkin/${data!.checkin_code}` : "";
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <Link href="/trainer/onsite" className="text-sm font-medium text-brand-ink">← เทรนที่ยิม</Link>
      <PageHeader title="ให้ลูกค้าสแกน" description={`${s.client?.full_name ?? "ลูกค้า"} · ${s.gym?.name ?? ""}`} />
      <Panel className="flex flex-col items-center gap-3 p-5 text-center">
        {s.status === "done" ? (
          <p className="text-lg font-semibold text-green">เช็คอินแล้ว</p>
        ) : live ? (
          <>
            <QrSvg text={url} label="QR เช็คอิน" className="size-64" />
            <p className="num text-2xl font-semibold tracking-[0.25em]">{data!.checkin_code}</p>
            <p className="text-sm text-muted">ลูกค้าเปิดกล้องมือถือสแกน แล้วกดยืนยันในแอปของลูกค้า · QR ใช้ได้ 10 นาที</p>
          </>
        ) : (
          <form action={startCheckin}><input type="hidden" name="session_id" value={s.id} /><SubmitButton>เปิด QR ใหม่</SubmitButton></form>
        )}
      </Panel>
    </div>
  );
}
