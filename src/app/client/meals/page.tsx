import { getMyCoach, requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { planSide } from "@/lib/care";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate, formatTime, isISODate, todayISO, weekDates } from "@/lib/dates";
import { MEAL_SLOT_LABEL, MEAL_SLOT_ORDER } from "@/lib/constants";
import { round1, sumMacros } from "@/lib/nutrition";
import { signedUrlMap } from "@/lib/storage";
import { DateStrip, type DayMark } from "@/components/date-strip";
import { AdminNotice } from "@/components/admin/notice";
import { PlannerCard } from "@/components/care/meal-planner";
import { loadPlannerState } from "@/lib/meal-planner";
import { MealPhotoUpload } from "@/components/client/meal-photo-upload";
import { EmptyState, Panel, TargetBar, PageHeader } from "@/components/ui/misc";
import type { Meal, MealLog, MealPlan } from "@/types/db";

export const metadata = { title: "แผนอาหาร" };

function LogItem({ log, url }: { log: MealLog; url?: string }) {
  return (
    <li className="flex gap-3">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed URL จาก Supabase Storage
        <img src={url} alt="รูปอาหารที่ส่ง" className="size-16 shrink-0 rounded-md object-cover" />
      ) : (
        <div className="size-16 shrink-0 rounded-md bg-surface-2" />
      )}
      <div className="min-w-0 text-sm">
        <p className="text-muted">
          ส่งเมื่อ {formatTime(log.created_at)}
          {log.client_note ? ` — ${log.client_note}` : ""}
        </p>
        {log.trainer_feedback ? (
          <p className="mt-1 rounded-md bg-brand-soft px-2.5 py-1.5 text-ink">
            <span className="font-medium text-brand-ink">โค้ช: </span>
            {log.trainer_feedback}
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted">รอโค้ชคอมเมนต์</p>
        )}
      </div>
    </li>
  );
}

export default async function ClientMealsPage({ searchParams }: { searchParams: Promise<{ date?: string; ok?: string; error?: string }> }) {
  const profile = await requireRole("client");
  const { date, ok, error } = await searchParams;
  const today = todayISO();
  const selected = isISODate(date) ? date : today;
  const week = weekDates(selected);
  const supabase = await createClient();

  const [mealsRes, planRes, logsRes] = await Promise.all([
    supabase.from("meals").select("*").eq("client_id", profile.id).gte("scheduled_date", week[0]).lte("scheduled_date", week[6]),
    supabase
      .from("meal_plans")
      .select("*")
      .eq("client_id", profile.id)
      .lte("start_date", selected)
      .gte("end_date", selected)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("meal_logs").select("*").eq("client_id", profile.id).eq("log_date", selected).order("created_at"),
  ]);

  const weekMeals = (mealsRes.data ?? []) as Meal[];
  const plan = planRes.data as MealPlan | null;
  const logs = (logsRes.data ?? []) as MealLog[];
  // ถ้ามีหลายแผนซ้อนวันเดียวกัน แสดงเมนูจากแผนล่าสุด
  const dayMeals = weekMeals
    .filter((m) => m.scheduled_date === selected && (!plan || m.meal_plan_id === plan.id))
    .sort((a, b) => MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot] || a.position - b.position);
  const totals = sumMacros(dayMeals);
  const urls = await signedUrlMap(supabase, "meal-photos", logs.map((l) => l.photo_path));
  // who wrote the plan: the online coach or a trainer at the gym (README 6.26); only a name, read with the server key
  const [coach, planner] = plan
    ? await Promise.all([getMyCoach(profile.id), createAdminClient().from("profiles").select("full_name").eq("id", plan.trainer_id).maybeSingle()])
    : [null, null];
  const plannerName = (planner?.data?.full_name as string | undefined)?.split(" ")[0];

  const marks: Record<string, DayMark> = {};
  for (const m of weekMeals) marks[m.scheduled_date] = "planned";
  const offPlan = logs.filter((l) => !l.meal_id || !dayMeals.some((m) => m.id === l.meal_id));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="แผนอาหาร" description={<>
        {formatThaiDate(selected, "long")}
        {plan && plannerName && <> · แผนจาก{plannerName} ({planSide(plan.trainer_id, coach?.trainer_id) === "online" ? "เทรนออนไลน์" : "เทรนออนไซด์"})</>}
      </>} />
      <AdminNotice ok={ok} error={error} />
      {/* who plans (README 6.43): training with two people, the client picks */}
      <PlannerCard s={await loadPlannerState(supabase, profile.id)} back="/client/meals" />

      <DateStrip selected={selected} today={today} basePath="/client/meals" marks={marks} />

      {dayMeals.length === 0 ? (
        <EmptyState title="ไม่มีเมนูในวันนี้" body="ถ้ากินนอกแผน ส่งรูปให้เทรนเนอร์ดูได้ด้านล่าง" />
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] md:items-start">
          <ol className="flex flex-col gap-3">
            {dayMeals.map((m) => {
              const mealLogs = logs.filter((l) => l.meal_id === m.id);
              return (
                <li key={m.id}>
                  <Panel className="p-4">
                    <p className="text-xs font-medium text-muted">{MEAL_SLOT_LABEL[m.slot]}</p>
                    <div className="mt-0.5 flex items-baseline justify-between gap-3">
                      <h2 className="font-display text-lg font-semibold">{m.name}</h2>
                      {m.calories != null && (
                        <span className="num shrink-0 font-medium">
                          {m.calories} <span className="text-sm font-normal text-muted">kcal</span>
                        </span>
                      )}
                    </div>
                    {m.description && <p className="mt-1 text-[15px] text-muted">{m.description}</p>}
                    <p className="num mt-2 flex gap-4 text-sm">
                      <span>
                        <span className="text-muted">P</span> {round1(Number(m.protein_g ?? 0))}g
                      </span>
                      <span>
                        <span className="text-muted">C</span> {round1(Number(m.carbs_g ?? 0))}g
                      </span>
                      <span>
                        <span className="text-muted">F</span> {round1(Number(m.fat_g ?? 0))}g
                      </span>
                    </p>
                    {mealLogs.length > 0 && (
                      <ul className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
                        {mealLogs.map((l) => (
                          <LogItem key={l.id} log={l} url={urls[l.photo_path]} />
                        ))}
                      </ul>
                    )}
                    {selected <= today && (
                      <div className="mt-3">
                        <MealPhotoUpload userId={profile.id} mealId={m.id} date={selected} />
                      </div>
                    )}
                  </Panel>
                </li>
              );
            })}
          </ol>

          <Panel className="flex flex-col gap-3 p-4 md:sticky md:top-6">
            <h2 className="font-semibold">รวมทั้งวัน</h2>
            <TargetBar label="พลังงาน" value={totals.calories} target={plan?.target_calories ?? null} unit="kcal" />
            <TargetBar label="โปรตีน" value={totals.protein_g} target={plan?.target_protein_g ?? null} unit="g" />
            <TargetBar label="คาร์โบไฮเดรต" value={totals.carbs_g} target={plan?.target_carbs_g ?? null} unit="g" />
            <TargetBar label="ไขมัน" value={totals.fat_g} target={plan?.target_fat_g ?? null} unit="g" />
            {plan?.notes && <p className="border-t border-line pt-3 text-sm text-muted">{plan.notes}</p>}
          </Panel>
        </div>
      )}

      {selected <= today && (
        <Panel className="p-4">
          <h2 className="font-semibold">มื้อนอกแผน</h2>
          <p className="mb-3 text-sm text-muted">กินอะไรที่ไม่อยู่ในแผน ส่งรูปให้โค้ชช่วยปรับมื้อถัดไป</p>
          {offPlan.length > 0 && (
            <ul className="mb-3 flex flex-col gap-3">
              {offPlan.map((l) => (
                <LogItem key={l.id} log={l} url={urls[l.photo_path]} />
              ))}
            </ul>
          )}
          <MealPhotoUpload userId={profile.id} mealId={null} date={selected} label="ส่งรูปอาหาร" tourTarget={selected <= today} />
        </Panel>
      )}
    </div>
  );
}
