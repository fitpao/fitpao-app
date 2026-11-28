import { notFound } from "next/navigation";
import { requireMyClient } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatThaiDate } from "@/lib/dates";
import { one } from "@/lib/one";
import { getMembership } from "@/lib/subscription";
import { DayEditor } from "@/components/monitor/day-editor";
import { exerciseLibrary } from "@/lib/exercises-data";
import { ClientHeader } from "@/components/trainer/client-header";
import { ButtonLink } from "@/components/ui/button";
import type { WorkoutWithExercises } from "@/types/db";

export const metadata = { title: "แก้โปรแกรมรายวัน" };

export default async function EditWorkoutDayPage({ params }: { params: Promise<{ clientId: string; workoutId: string }> }) {
  const { clientId, workoutId } = await params;
  const { client } = await requireMyClient(clientId);
  const supabase = await createClient();
  const [member, { data }] = await Promise.all([getMembership(supabase, clientId), supabase
    .from("workouts")
    .select("*, workout_exercises(*, set_logs(id)), workout_checkins(workout_id)")
    .eq("id", workoutId)
    .eq("client_id", clientId)
    .order("position", { referencedTable: "workout_exercises" })
    .maybeSingle()]);
  if (!data) notFound();
  const w = data as WorkoutWithExercises;
  const logged = !!one(w.workout_checkins) || w.workout_exercises.some((e) => e.set_logs.length > 0);
  const back = `/trainer/clients/${clientId}#program`;

  return (
    <div className="flex flex-col gap-5">
      <ClientHeader clientId={clientId} name={client.full_name} athlete={member.current?.package.tier === "athlete"} />
      <div>
        <h2 className="text-xl font-semibold">แก้โปรแกรม{formatThaiDate(w.scheduled_date, "weekday")}ที่ {formatThaiDate(w.scheduled_date, "short")}</h2>
        <p className="text-sm text-muted">แก้เฉพาะวันนี้ วันอื่นในโปรแกรมไม่เปลี่ยน</p>
      </div>
      {logged ? (
        <div className="flex flex-col items-start gap-3 rounded-[14px] bg-yellow-soft px-4 py-3">
          <p className="text-[15px]">ลูกค้าบันทึกการฝึกวันนี้แล้ว จึงแก้ไม่ได้ เพื่อไม่ให้ผลที่บันทึกไว้หาย ถ้าต้องการปรับ ให้แก้วันถัดไปแทน</p>
          <ButtonLink href={back} size="sm" variant="secondary">กลับ</ButtonLink>
        </div>
      ) : (
        <DayEditor
          library={await exerciseLibrary()}
          clientId={clientId}
          workoutId={w.id}
          backHref={back}
          initial={{
            title: w.title, notes: w.notes ?? "", is_rest_day: w.is_rest_day,
            exercises: w.workout_exercises.map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, weight_kg: e.weight_kg, rest_seconds: e.rest_seconds, tempo: e.tempo, notes: e.notes })),
          }}
        />
      )}
    </div>
  );
}
