import { Moon } from "lucide-react";
import { getMyCoach, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { byoConnected } from "@/lib/coach-access";
import { formatThaiDate, isISODate, todayISO, weekDates } from "@/lib/dates";
import { one } from "@/lib/one";
import { DateStrip, type DayMark } from "@/components/date-strip";
import { WorkoutLogger } from "@/components/client/workout-logger";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { BuyFirst } from "@/components/client/buy-first";
import { getMembership, neverPaid } from "@/lib/subscription";

import type { Program, WorkoutWithExercises } from "@/types/db";

export const metadata = { title: "โปรแกรมฝึก" };

type Row = WorkoutWithExercises & { program: Pick<Program, "title" | "notes"> | null };

export default async function ClientWorkoutsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const profile = await requireRole("client");
  const { date } = await searchParams;
  const today = todayISO();
  const selected = isISODate(date) ? date : today;
  const week = weekDates(selected);

  const supabase = await createClient();
  // online coaching starts after buying a package: before that there's nothing from the coach to show
  const [member, coach] = await Promise.all([getMembership(supabase, profile.id), getMyCoach(profile.id)]);
  if (neverPaid(member) && !(await byoConnected(supabase, profile.id))) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="โปรแกรมฝึก" />
        <BuyFirst coach={coach?.trainer.full_name ?? null} what="โปรแกรมฝึกและแผนอาหาร" />
      </div>
    );
  }
  const { data } = await supabase
    .from("workouts")
    .select("*, program:programs(title, notes), workout_exercises(*, set_logs(*)), workout_checkins(*)")
    .eq("client_id", profile.id)
    .gte("scheduled_date", week[0])
    .lte("scheduled_date", week[6])
    .order("position")
    .order("position", { referencedTable: "workout_exercises" });

  const rows = ((data ?? []) as Row[]).map((w) => ({ ...w, workout_checkins: one(w.workout_checkins) }));

  const marks: Record<string, DayMark> = {};
  for (const d of week) {
    const items = rows.filter((w) => w.scheduled_date === d);
    const training = items.filter((w) => !w.is_rest_day);
    if (!items.length) continue;
    if (!training.length) marks[d] = "rest";
    else if (training.every((w) => w.workout_checkins)) marks[d] = "done";
    else marks[d] = d < today ? "missed" : "planned";
  }

  const dayWorkouts = rows.filter((w) => w.scheduled_date === selected);

  return (
    <div className="flex flex-col gap-5">
<PageHeader title="โปรแกรมฝึก" description={formatThaiDate(selected, "long")} />

      <DateStrip selected={selected} today={today} basePath="/client/workouts" marks={marks} />

      {dayWorkouts.length === 0 && (
        <EmptyState title="ไม่มีโปรแกรมในวันนี้" body="เลือกวันอื่นจากแถบด้านบน หรือทักแชทถามโค้ชได้เลย" />
      )}

      {dayWorkouts.map((w) =>
        w.is_rest_day ? (
          <section key={w.id} className="flex items-start gap-3 rounded-[10px] border border-line bg-surface p-4">
            <Moon className="mt-0.5 text-muted" size={20} aria-hidden />
            <div>
              <h2 className="font-semibold">วันพัก</h2>
              <p className="text-[15px] text-muted">{w.notes || "พักฟื้น ยืดเหยียด และนอนให้พอ"}</p>
            </div>
          </section>
        ) : (
          <section key={w.id} className="flex flex-col gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold">{w.title || "Workout"}</h2>
              {w.program && <p className="text-sm text-muted">{w.program.title}</p>}
            </div>
            <WorkoutLogger workout={w} editable={selected <= today} />
          </section>
        ),
      )}
    </div>
  );
}
