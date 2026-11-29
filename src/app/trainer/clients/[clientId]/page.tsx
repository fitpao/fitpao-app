import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Pencil, Plus, Trash2 } from "lucide-react";
import { requireMyClient } from "@/lib/auth";
import { ReferBox } from "@/components/wellness/refer-box";
import { createClient } from "@/lib/supabase/server";
import { addDays, formatDateTime, formatThaiDate, startOfWeek, todayISO } from "@/lib/dates";
import { PERIOD_LABELS } from "@/lib/constants";
import { formatKg } from "@/lib/format";
import { loadMonitoring } from "@/lib/monitor-data";
import { ago, nextTitle } from "@/lib/monitor";
import { NotPaidYet } from "@/components/trainer/not-paid";
import { AdminNotice } from "@/components/admin/notice";
import { PlannerBox } from "@/components/care/meal-planner";
import { loadPlannerState } from "@/lib/meal-planner";
import { paidNow } from "@/lib/subscription";
import { ClientHeader } from "@/components/trainer/client-header";
import { byUrgency, FlagList, Timeline, TimelineLegend } from "@/components/monitor/flags";
import { CopyWeekForm, type WeekOption } from "@/components/monitor/copy-week";
import { WeightChart } from "@/components/body/weight-chart";
import type { BodyLog } from "@/types/db";
import { signedUrlMap } from "@/lib/storage";
import { one } from "@/lib/one";
import { deleteProgram } from "@/actions/workouts";
import { deleteMealPlan, giveMealFeedback } from "@/actions/meals";
import { ButtonLink } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/field";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/ui/misc";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormCheck, Meal, MealLog, MealPlan, Program, WorkoutWithExercises } from "@/types/db";

const FEEL = ["เบามาก", "เบา", "พอดี", "หนัก", "หนักสุด"];

function Tile({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] px-4 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-0.5 truncate font-display text-xl font-semibold">
        <span className="num">{value}</span>
        {unit && <span className="ml-1 text-sm font-normal text-muted">{unit}</span>}
      </p>
      {sub && <p className="truncate text-sm text-muted">{sub}</p>}
    </div>
  );
}

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ created?: string; ok?: string; error?: string }>;
}) {
  const { clientId } = await params;
  const { created, ok, error } = await searchParams;
  const { trainer, client, relationship } = await requireMyClient(clientId);
  const supabase = await createClient();
  const today = todayISO();
  const from = addDays(today, -13);
  const mon = startOfWeek(today);

  const [{ snapshots, members }, weekRes, workoutsRes, programsRes, plansRes, logsRes, formsRes, bodyRes] = await Promise.all([
    loadMonitoring(supabase, trainer.id, [relationship], today),
    supabase.from("workouts").select("id, scheduled_date, is_rest_day, title, program:programs(title), workout_exercises(count)").eq("client_id", clientId).gte("scheduled_date", addDays(mon, -7)).lte("scheduled_date", addDays(mon, 13)).order("scheduled_date"),
    supabase
      .from("workouts")
      .select("*, workout_exercises(*, set_logs(*)), workout_checkins(*)")
      .eq("client_id", clientId)
      .gte("scheduled_date", from)
      .lte("scheduled_date", addDays(today, 6))
      .order("scheduled_date", { ascending: false })
      .order("position", { referencedTable: "workout_exercises" }),
    supabase.from("programs").select("*").eq("client_id", clientId).order("start_date", { ascending: false }).limit(10),
    supabase.from("meal_plans").select("*").eq("client_id", clientId).order("start_date", { ascending: false }).limit(10),
    supabase
      .from("meal_logs")
      .select("*, meal:meals(name, slot)")
      .eq("client_id", clientId)
      .gte("log_date", from)
      .order("created_at", { ascending: false }),
    supabase.from("form_checks").select("*").eq("client_id", clientId).order("created_at", { ascending: false }).limit(5),
    supabase.from("body_logs").select("*").eq("client_id", clientId).order("log_date", { ascending: false }).limit(30),
  ]);
  const snap = snapshots.get(clientId)!;
  const member = members.get(clientId)!;
  // one planner for meals and supplements (README 6.43): the client may have picked the trainer at the gym
  const [{ data: canPlan }, planner] = await Promise.all([supabase.rpc("can_plan_meals", { p_client: clientId }), loadPlannerState(supabase, clientId)]);
  const sub = member.current;
  // online coaching starts after the client buys a package (migration 20261130)
  const paid = paidNow(member);
  const body = (bodyRes.data ?? []) as BodyLog[];

  // weeks that can be copied forward (last week, this week, next week) and where to
  type WeekRow = { id: string; scheduled_date: string; is_rest_day: boolean; title: string; program: { title: string } | { title: string }[] | null; workout_exercises: { count: number }[] };
  const weekRows = (weekRes.data ?? []) as WeekRow[];
  const sources: WeekOption[] = [addDays(mon, -7), mon, addDays(mon, 7)]
    .map((m) => {
      const rows = weekRows.filter((w) => w.scheduled_date >= m && w.scheduled_date <= addDays(m, 6));
      return { mon: m, title: one(rows[0]?.program)?.title ?? "", days: rows.filter((w) => !w.is_rest_day).length };
    })
    .filter((w) => w.days > 0)
    .reverse();
  const targets = [mon, addDays(mon, 7), addDays(mon, 14), addDays(mon, 21)];
  const suggestTitle = Object.fromEntries(sources.map((w) => [w.mon, nextTitle(w.title || "โปรแกรมฝึก")]));
  const upcoming = weekRows.filter((w) => w.scheduled_date >= today && w.scheduled_date <= addDays(today, 6));
  const subtitle = [
    snap.profile, snap.goal,
    sub ? `${sub.package.name} เหลือ ${member.daysLeft} วัน${member.next ? " (ต่ออายุแล้ว)" : ""}` : member.expired ? "แพ็กเกจหมดแล้ว" : "ไม่มีแพ็กเกจ",
    `ล่าสุด ${ago(snap.lastActive)}`,
  ].filter(Boolean).join(" · ");
  const w = snap.weight;

  const workouts = ((workoutsRes.data ?? []) as WorkoutWithExercises[]).map((w) => ({
    ...w,
    workout_checkins: one(w.workout_checkins),
  }));
  const programs = (programsRes.data ?? []) as Program[];
  const plans = (plansRes.data ?? []) as MealPlan[];
  const logs = (logsRes.data ?? []) as (MealLog & { meal: Pick<Meal, "name" | "slot"> | null })[];
  const forms = (formsRes.data ?? []) as FormCheck[];
  const photoUrls = await signedUrlMap(supabase, "meal-photos", logs.map((l) => l.photo_path));

  return (
    <div className="flex flex-col gap-5">
      <ClientHeader clientId={clientId} name={client.full_name} level={snap.level} athlete={snap.athlete} subtitle={subtitle} cautions={snap.cautions} />
      {!paid && <NotPaidYet clientId={clientId} name={client.full_name} expired={member.expired} compact />}
      {created && (
        <p role="status" className="rounded-md bg-green-soft px-4 py-2.5 text-[15px] text-green">
          {created === "program" ? "ส่งโปรแกรมฝึกให้ลูกค้าแล้ว" : "ส่งแผนอาหารให้ลูกค้าแล้ว"}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="ฝึกตามแผน 14 วัน" value={snap.adherence.pct == null ? "-" : `${snap.adherence.pct}%`} sub={`${snap.adherence.done}/${snap.adherence.due} วันฝึก`} />
        <Tile
          label="ฝึกล่าสุด"
          value={snap.lastCheckin ? snap.lastCheckin.title || "Workout" : "-"}
          sub={snap.lastCheckin ? `${formatThaiDate(snap.lastCheckin.date)}${snap.lastCheckin.rating ? ` · รู้สึก${FEEL[snap.lastCheckin.rating - 1]}` : ""}` : "ยังไม่เคยเช็คอิน"}
        />
        <Tile
          label="แผนอาหาร"
          value={snap.mealKcal ? `${snap.mealKcal.toLocaleString("th-TH")}` : snap.hasMealPlan ? "มีแผน" : "-"}
          unit={snap.mealKcal ? "kcal/วัน" : undefined}
          sub={`รูปอาหาร 7 วัน: ${snap.photos7} รูป`}
        />
        <Tile
          label="น้ำหนัก"
          value={w ? `${w.latest}` : "-"}
          unit={w ? "kg" : undefined}
          sub={
            w?.delta != null ? (
              <span className={`inline-flex items-center gap-0.5 ${w.onTrack === false ? "text-red" : w.onTrack ? "text-green" : ""}`}>
                {w.delta > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
                {w.delta > 0 ? "+" : ""}{w.delta} kg {w.onTrack == null ? "" : w.onTrack ? "ตามเป้า" : "สวนเป้า"}
              </span>
            ) : w ? `บันทึก ${formatThaiDate(w.date)}` : "ยังไม่เคยบันทึก"
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <Panel>
          <PanelHeader title="สิ่งที่ต้องทำ" action={snap.flags.length > 0 && <span className="num text-sm text-muted">{snap.flags.length}</span>} />
          <FlagList flags={[...snap.flags].sort(byUrgency)} hidden={snap.hidden} />
        </Panel>

        <section id="program" className="scroll-mt-20">
          <Panel>
            <PanelHeader
              title="โปรแกรม 2 สัปดาห์"
              action={
                !paid ? <span className="text-sm text-muted">รอลูกค้าซื้อแพ็กเกจ</span> :
                <span className="flex gap-1.5">
                  {canPlan && <ButtonLink href={`/trainer/clients/${clientId}/meal-plans/new`} variant="secondary" size="sm" className="whitespace-nowrap"><Plus size={14} aria-hidden /> แผนอาหาร</ButtonLink>}
                  <ButtonLink href={`/trainer/clients/${clientId}/programs/new`} size="sm" className="whitespace-nowrap" data-tour="new-program"><Plus size={14} aria-hidden /> โปรแกรม</ButtonLink>
                </span>
              }
            />
            <div className="flex flex-col gap-3 p-4">
              <Timeline days={snap.timeline} today={today} hrefFor={(wid) => `/trainer/clients/${clientId}/workouts/${wid}`} />
              <TimelineLegend />
              <p className="text-xs text-muted">แตะช่องวันเพื่อแก้โปรแกรมเฉพาะวันนั้น</p>
            </div>
            {upcoming.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {upcoming.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-2 text-[15px]">
                    <span className="w-20 shrink-0 text-sm text-muted">{formatThaiDate(d.scheduled_date, "weekdayShort")} {formatThaiDate(d.scheduled_date)}</span>
                    <span className="min-w-0 flex-1 truncate">{d.is_rest_day ? "วันพัก" : <>{d.title || "Workout"} <span className="text-muted">· {d.workout_exercises?.[0]?.count ?? 0} ท่า</span></>}</span>
                    <Link href={`/trainer/clients/${clientId}/workouts/${d.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-ink"><Pencil size={14} aria-hidden /> แก้</Link>
                  </li>
                ))}
              </ul>
            )}
            <details className="border-t border-line" open={!snap.nextWeekPlanned && sources.length > 0}>
              <summary className="cursor-pointer px-4 py-3 font-medium text-brand-ink">คัดลอกสัปดาห์ + เพิ่มน้ำหนัก</summary>
              <div className="px-4 pb-4">
                <CopyWeekForm clientId={clientId} sources={sources} targets={targets} suggestTitle={suggestTitle} />
              </div>
            </details>
          </Panel>
        </section>
      </div>

      {body.length > 0 && (
        <Panel className="scroll-mt-20" id="body">
          <PanelHeader
            title="สัดส่วนร่างกาย"
            action={<span className="num text-sm text-muted">ล่าสุด {Number(body[0].weight_kg)} kg{body[0].waist_cm != null ? ` · เอว ${Number(body[0].waist_cm)} cm` : ""}{body[0].body_fat_pct != null ? ` · ไขมัน ${Number(body[0].body_fat_pct)}%` : ""}</span>}
          />
          <div className="p-4"><WeightChart logs={body} /></div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-5">
          {/* ผลการฝึก: เทียบที่สั่งกับที่ทำจริง */}
          <Panel id="workouts" className="scroll-mt-20">
            <PanelHeader title="ผลการฝึก 2 สัปดาห์ล่าสุด" />
            {workouts.length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ยังไม่มีโปรแกรมในช่วงนี้</p>
            ) : (
              <ul className="divide-y divide-line">
                {workouts.map((w) => {
                  const ci = w.workout_checkins;
                  const status = w.is_rest_day ? (
                    <Badge>พัก</Badge>
                  ) : ci ? (
                    <Badge tone="green">เสร็จ</Badge>
                  ) : w.scheduled_date < today ? (
                    <Badge tone="red">ไม่ได้เช็คอิน</Badge>
                  ) : w.scheduled_date === today ? (
                    <Badge tone="blue">วันนี้</Badge>
                  ) : (
                    <Badge>รอถึงวัน</Badge>
                  );
                  return (
                    <li key={w.id}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-surface-2">
                          <span className="w-16 shrink-0 text-sm text-muted">{formatThaiDate(w.scheduled_date, "dayMonth")}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{w.is_rest_day ? "Rest day" : w.title || "Workout"}</span>
                          {status}
                        </summary>
                        {!w.is_rest_day && (
                          <div className="px-4 pb-4">
                            {ci && (ci.rating || ci.client_note) && (
                              <p className="mb-3 rounded-md bg-surface-2 px-3 py-2 text-sm">
                                {ci.rating ? <span className="font-medium">รู้สึก{FEEL[ci.rating - 1]} </span> : null}
                                {ci.client_note}
                              </p>
                            )}
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="text-left text-xs text-muted">
                                  <th className="py-1 font-normal">ท่า</th>
                                  <th className="py-1 font-normal">สั่ง</th>
                                  <th className="py-1 font-normal">ทำจริง (กก.×ครั้ง)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-line">
                                {w.workout_exercises.map((ex) => (
                                  <tr key={ex.id} className="align-top">
                                    <td className="py-1.5 pr-2">{ex.name}</td>
                                    <td className="num py-1.5 pr-2 whitespace-nowrap text-muted">
                                      {ex.sets}×{ex.reps} {ex.weight_kg != null ? `@${formatKg(ex.weight_kg)}` : ""}
                                    </td>
                                    <td className="num py-1.5">
                                      {ex.set_logs.length ? (
                                        [...ex.set_logs]
                                          .sort((a, b) => a.set_number - b.set_number)
                                          .map((l, i) => {
                                            // lighter than prescribed = the client couldn't manage it today
                                            const light = ex.weight_kg != null && l.weight_kg != null && Number(l.weight_kg) < Number(ex.weight_kg);
                                            return (
                                              <span key={l.set_number}>
                                                {i > 0 && ", "}
                                                <span className={light ? "font-semibold text-red" : undefined} title={light ? "ต่ำกว่าที่สั่ง" : undefined}>
                                                  {`${l.weight_kg ?? "BW"}×${l.reps ?? "-"}`}
                                                </span>
                                              </span>
                                            );
                                          })
                                      ) : (
                                        <span className="text-muted">-</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {w.workout_exercises.some((ex) => ex.weight_kg != null && ex.set_logs.some((l) => l.weight_kg != null && Number(l.weight_kg) < Number(ex.weight_kg))) && (
                              <p className="mt-2 text-xs text-muted"><span className="font-semibold text-red">ตัวแดง</span> = ลูกค้ายกเบากว่าที่สั่ง</p>
                            )}
                          </div>
                        )}
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {/* รูปอาหาร */}
          <Panel id="meals" className="scroll-mt-20">
            <PanelHeader title="รูปอาหารที่ลูกค้าส่ง" />
            {logs.length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ยังไม่มีรูปใน 2 สัปดาห์นี้</p>
            ) : (
              <ul className="divide-y divide-line">
                {logs.map((l) => (
                  <li key={l.id} className="flex gap-3 p-4" data-tour={l.id === logs.find((x) => !x.trainer_feedback)?.id ? "meal-reply" : undefined}>
                    {photoUrls[l.photo_path] ? (
                      <a href={photoUrls[l.photo_path]} target="_blank" rel="noreferrer" className="shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed URL */}
                        <img src={photoUrls[l.photo_path]} alt={l.meal?.name ?? "รูปอาหาร"} className="size-24 rounded-md object-cover" />
                      </a>
                    ) : (
                      <div className="size-24 shrink-0 rounded-md bg-surface-2" />
                    )}
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">{l.meal?.name ?? "มื้อนอกแผน"}</p>
                      <p className="text-muted">
                        {formatDateTime(l.created_at)}
                        {l.client_note ? ` — ${l.client_note}` : ""}
                      </p>
                      {l.trainer_feedback ? (
                        <p className="mt-2 rounded-md bg-brand-soft px-2.5 py-1.5">{l.trainer_feedback}</p>
                      ) : (
                        <form action={giveMealFeedback} className="mt-2 flex gap-2">
                          <input type="hidden" name="log_id" value={l.id} />
                          <input type="hidden" name="client_id" value={clientId} />
                          <Input name="feedback" placeholder="คอมเมนต์ เช่น โปรตีนน้อยไป เพิ่มไข่ 2 ฟอง" required className="h-9 text-sm" />
                          <SubmitButton size="sm" pendingText="…">
                            ส่ง
                          </SubmitButton>
                        </form>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title="โปรแกรมฝึก" />
            {programs.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="ยังไม่มีโปรแกรม"
                  action={
                    paid ? (
                      <ButtonLink href={`/trainer/clients/${clientId}/programs/new`} size="sm">
                        สร้างโปรแกรมแรก
                      </ButtonLink>
                    ) : <span className="text-sm text-muted">ส่งได้เมื่อลูกค้าซื้อแพ็กเกจ</span>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {programs.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.title}</p>
                      <p className="text-sm text-muted">
                        {PERIOD_LABELS[p.period]} {formatThaiDate(p.start_date, "dayMonth")} ถึง {formatThaiDate(p.end_date, "dayMonth")}
                      </p>
                    </div>
                    <form action={deleteProgram}>
                      <input type="hidden" name="program_id" value={p.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <ConfirmButton
                        message={`ลบโปรแกรม "${p.title}"? บันทึกการฝึกของลูกค้าในโปรแกรมนี้จะหายไปด้วย`}
                        className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red"
                      >
                        <Trash2 size={16} aria-label="ลบโปรแกรม" />
                      </ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <AdminNotice ok={ok} error={error} />
          <PlannerBox s={planner} me={trainer.id} clientName={client.full_name} back={`/trainer/clients/${clientId}`} />
          <Panel id="meals">
            <PanelHeader title="แผนอาหาร" action={canPlan ? <ButtonLink href={`/trainer/clients/${clientId}/meal-plans/new`} variant="secondary" size="sm"><Plus size={14} aria-hidden /> สร้าง</ButtonLink> : paid ? <span className="text-sm text-muted">ดูได้อย่างเดียว</span> : undefined} />
            {plans.length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ยังไม่มีแผนอาหาร</p>
            ) : (
              <ul className="divide-y divide-line">
                {plans.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.title}</p>
                      <p className="num text-sm text-muted">
                        {p.target_calories ?? "-"} kcal P{p.target_protein_g ?? "-"} C{p.target_carbs_g ?? "-"} F{p.target_fat_g ?? "-"}
                      </p>
                    </div>
                    {canPlan && (
                      <form action={deleteMealPlan}>
                        <input type="hidden" name="meal_plan_id" value={p.id} />
                        <input type="hidden" name="client_id" value={clientId} />
                        <ConfirmButton message={`ลบแผน "${p.title}"?`} className="rounded-md p-2 text-muted hover:bg-red-soft hover:text-red">
                          <Trash2 size={16} aria-label="ลบแผนอาหาร" />
                        </ConfirmButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="คลิปตรวจฟอร์ม" />
            {forms.length === 0 ? (
              <p className="p-4 text-[15px] text-muted">ยังไม่มีคลิป</p>
            ) : (
              <ul className="divide-y divide-line">
                {forms.map((f) => (
                  <li key={f.id}>
                    <Link href={`/trainer/form-checks/${f.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                      <span className="truncate font-medium">{f.exercise_name}</span>
                      {f.status === "reviewed" ? (
                        <Badge tone="green">
                          <span className="num">{f.score}/10</span>
                        </Badge>
                      ) : (
                        <Badge tone="yellow">รอตรวจ</Badge>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
      <ReferBox trainerId={trainer.id} clientId={clientId} clientName={client.full_name} back={`/trainer/clients/${clientId}`} />
    </div>
  );
}
