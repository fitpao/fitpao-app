import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { POSTURE, TESTS } from "@/lib/fitness";
import { saveFitnessTest } from "@/actions/fitness";
import { AdminNotice } from "@/components/admin/notice";
import { FitnessTable, type FitnessRow } from "@/components/onsite/fitness-table";
import { Input, Label, Textarea } from "@/components/ui/field";
import { PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ทดสอบสมรรถภาพ" };

/** the CPT-style test at the gym: a pre-test screen (pulse, blood pressure), four tests and the overhead squat */
export default async function AssessPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const [{ clientId }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) notFound();
  const db = createAdminClient();
  const [{ count }, { data: client }, { data: rows }] = await Promise.all([
    db.from("session_packs").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("trainer_id", me.id).eq("status", "paid"),
    db.from("profiles").select("full_name").eq("id", clientId).maybeSingle(),
    db.from("fitness_tests").select("id, day, rhr, sys, dia, pushup, plank, reach, step, posture, note").eq("client_id", clientId).order("day", { ascending: false }).limit(6),
  ]);
  if (!count || !client) notFound();
  const prev = (rows ?? [])[0] as FitnessRow | undefined;
  const last = (k: keyof FitnessRow) => (prev && prev[k] != null ? ` · ครั้งก่อน ${prev[k]}` : "");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link href="/trainer/onsite" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> เทรนที่ยิม</Link>
      <PageHeader title="ทดสอบสมรรถภาพ" description={`${client.full_name} · คัดกรองก่อนทดสอบ แบบทดสอบ 4 อย่าง และท่าทาง ลูกค้าเห็นผลในแอปและเทียบกับครั้งก่อน`} />
      <AdminNotice ok={sp.ok} error={sp.error} />
      {(rows ?? []).length > 0 && <Panel><PanelHeader title="ผลที่ผ่านมา" /><FitnessTable rows={(rows ?? []) as FitnessRow[]} /></Panel>}
      <form action={saveFitnessTest} className="flex flex-col gap-4">
        <input type="hidden" name="client_id" value={clientId} />
        <Panel>
          <PanelHeader title="คัดกรองก่อนทดสอบ" />
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            <Label hint={`ครั้ง/นาที${last("rhr")}`}>ชีพจรขณะพัก<Input name="rhr" inputMode="numeric" className="num" /></Label>
            <Label hint={`mmHg${last("sys")}`}>ความดันตัวบน<Input name="sys" inputMode="numeric" className="num" /></Label>
            <Label hint={`mmHg${last("dia")}`}>ความดันตัวล่าง<Input name="dia" inputMode="numeric" className="num" /></Label>
          </div>
          <p className="border-t border-line px-4 py-2 text-xs text-muted">ถ้าความดันตั้งแต่ 160/100 ขึ้นไป งดทดสอบหนักวันนี้ (ระบบไม่บันทึก Step test) และแนะนำให้ลูกค้าพบแพทย์ก่อน เป็นการคัดกรองเบื้องต้น ไม่ใช่การวินิจฉัย ไม่ต้องวัดถ้าไม่มีเครื่อง</p>
        </Panel>
        <Panel>
          <PanelHeader title="แบบทดสอบ" />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {TESTS.map((t) => (
              <Label key={t.key} hint={`${t.hint}${last(t.key)} · เกณฑ์ "ดี" ${t.higherBetter ? `ตั้งแต่ ${t.bands[1]}` : `ไม่เกิน ${t.bands[0]}`}`}>
                {t.label}
                <span className="flex items-center gap-2"><Input name={t.key} inputMode="decimal" className="num" /><span className="shrink-0 text-sm text-muted">{t.unit}</span></span>
              </Label>
            ))}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="ท่าทาง (Overhead squat)" />
          <div className="flex flex-wrap gap-2 p-4">
            {POSTURE.map((x) => (
              <label key={x} className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:text-white">
                <input type="checkbox" name="posture" value={x} className="sr-only" />{x}
              </label>
            ))}
          </div>
        </Panel>
        <Label>สรุปและแผนถัดไป<Textarea name="note" maxLength={1000} placeholder="เช่น สะโพกตึง ยืดก่อนเริ่มทุกครั้ง เน้น Goblet Squat 2 สัปดาห์" /></Label>
        <div><SubmitButton size="lg">บันทึกผลทดสอบ</SubmitButton></div>
        <p className="text-xs text-muted">เกณฑ์เป็นตัวอย่างทั่วไปสำหรับผู้ใหญ่ ผลถือเป็นข้อมูลสุขภาพ: ลูกค้าและเทรนเนอร์ที่บันทึกเท่านั้นที่เห็น</p>
      </form>
    </div>
  );
}
