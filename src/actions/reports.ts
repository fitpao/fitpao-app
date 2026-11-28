"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserId, requireMyClient } from "@/lib/auth";
import { formatThaiDate, toLocalISODate } from "@/lib/dates";
import { getMembership } from "@/lib/subscription";
import { buildReportStats, loadReportInputs, monthNo, reportWindow } from "@/lib/report";
import { firstIssue, reportSendSchema, type ReportSendInput } from "@/lib/validators";
import type { ActionResult } from "./workouts";

/** Coach sends the monthly report. Numbers are computed here from the database, never taken from the browser. */
export async function sendReport(input: ReportSendInput): Promise<ActionResult> {
  const parsed = reportSendSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const r = parsed.data;
  const { trainer, relationship } = await requireMyClient(r.client_id);
  const supabase = await createClient();

  const { from, to } = reportWindow();
  const stats = buildReportStats(await loadReportInputs(supabase, r.client_id, from, to), from, to);
  const member = await getMembership(supabase, r.client_id);
  const renew = r.renew_invite && (member.renewDue || member.expired);
  const month = monthNo(relationship.started_at, to);

  // written with the secret key: coaches cannot insert reports directly, so the numbers are always the ones computed above
  const { data: report, error } = await createAdminClient()
    .from("progress_reports")
    .insert({
      trainer_id: trainer.id, client_id: r.client_id, period_start: from, period_end: to, month_no: month,
      stats, note: r.note, next_goals: r.next_goals, renew_invite: renew,
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };

  await supabase.from("messages").insert({
    relationship_id: relationship.id, sender_id: trainer.id, report_id: report.id, renew_invite: renew,
    body: `สรุปความคืบหน้าเดือนที่ ${month} พร้อมแล้วครับ มีเป้าหมายเดือนหน้าอยู่ท้ายสรุป เปิดดูได้เลย`,
  });
  if (renew) await supabase.rpc("nudge_renewal", { p_client: r.client_id }); // "already today" is fine to ignore
  revalidatePath(`/trainer/clients/${r.client_id}/report`);
  revalidatePath("/trainer");
  return { ok: true };
}

/** Coach invites the client to renew: a chat message with a renew button (at most once a day) */
export async function nudgeRenewal(formData: FormData) {
  const clientId = String(formData.get("client_id"));
  const { trainer, client, relationship } = await requireMyClient(clientId);
  const supabase = await createClient();
  const member = await getMembership(supabase, clientId);
  if (!(member.renewDue || member.expired) || !member.renewPackage) return;
  const { error } = await supabase.rpc("nudge_renewal", { p_client: clientId });
  if (error) return; // already invited today
  const first = client.full_name.split(" ")[0] || "";
  await supabase.from("messages").insert({
    relationship_id: relationship.id, sender_id: trainer.id, renew_invite: true,
    body: member.expired
      ? `แพ็กเกจ${member.renewPackage.name}ของ${first}หมดแล้วครับ ถ้าพร้อมกลับมาฝึกต่อ กดต่ออายุได้เลย โค้ชจะจัดแผนให้ทันที`
      : `แพ็กเกจ${member.renewPackage.name}ของ${first}จะหมดวันที่ ${formatThaiDate(toLocalISODate(member.until!), "short")} ครับ ถ้าจะไปต่อ กดต่ออายุจากปุ่มนี้ได้เลย แผนเดือนหน้าจะได้ต่อเนื่อง`,
  });
  revalidatePath(`/trainer/clients/${clientId}/report`);
}

export async function markReportRead(reportId: string): Promise<ActionResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, error: "กรุณาเข้าสู่ระบบใหม่" };
  const supabase = await createClient();
  await supabase.from("progress_reports").update({ read_at: new Date().toISOString() }).eq("id", reportId).eq("client_id", userId).is("read_at", null);
  revalidatePath("/client/reports");
  return { ok: true };
}
