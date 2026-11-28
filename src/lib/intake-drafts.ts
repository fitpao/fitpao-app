import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeTargets, fromRow, generateMealPlan, generateProgram, INJURY_AREAS } from "@/lib/intake";
import type { ProgramDraft } from "@/components/trainer/program-builder";
import type { MealPlanDraft } from "@/components/trainer/meal-plan-builder";
import type { ClientIntake } from "@/types/db";

export interface AutoNotes { held: boolean; lines: string[] }

async function loadIntake(supabase: SupabaseClient, clientId: string) {
  const { data } = await supabase.from("client_intakes").select("*").eq("client_id", clientId).maybeSingle();
  const r = data as ClientIntake | null;
  return r && r.goal && r.weight_kg && r.height_cm && r.age && r.sex ? r : null;
}

/** Program draft from the client's intake (the coach reviews and edits before saving) */
export async function programDraft(supabase: SupabaseClient, clientId: string, start: string): Promise<{ draft: ProgramDraft; notes: AutoNotes } | null> {
  const r = await loadIntake(supabase, clientId);
  if (!r) return null;
  const g = generateProgram(fromRow(r), start);
  return {
    draft: {
      title: g.title,
      notes: g.rules.join("\n"),
      days: g.days.map((d) => ({ date: d.date, title: d.title, notes: d.notes, is_rest_day: d.rest, exercises: d.exercises.map((e) => ({ name: e.name, sets: e.sets, reps: e.reps, rest_seconds: e.rest || null, notes: e.notes })) })),
    },
    notes: {
      held: r.screening_level === "clearance" && !r.clearance_received_at,
      lines: [...g.substitutions.map((s) => `${s.from} → ${s.to} (เลี่ยง${INJURY_AREAS[s.area]})`), ...g.rules],
    },
  };
}

/** Meal plan draft: energy/macros from the intake, menus that respect allergies, diet and dislikes */
export async function mealPlanDraft(supabase: SupabaseClient, clientId: string, start: string): Promise<{ draft: MealPlanDraft; notes: AutoNotes } | null> {
  const r = await loadIntake(supabase, clientId);
  if (!r) return null;
  const i = fromRow(r);
  const t = computeTargets(i);
  const g = generateMealPlan(i, t, start);
  return {
    draft: {
      title: `แผนอาหาร ${t.kcal.toLocaleString("th-TH")} kcal (สร้างอัตโนมัติ)`,
      notes: [...t.notes, ...g.warnings].join("\n"),
      targets: { protein: t.p, carbs: t.c, fat: t.f, calories: t.kcal },
      days: g.days.map((d) => ({ date: d.date, meals: d.meals.map((m) => ({ slot: m.slot, name: m.name, description: m.desc, protein_g: m.p, carbs_g: m.c, fat_g: m.f, calories: m.kcal })) })),
    },
    notes: {
      held: r.screening_level === "clearance" && !r.clearance_received_at,
      lines: [
        ...t.steps.map((s) => `${s.label}: ${s.value}`),
        ...(g.excluded.length ? [`ตัดเมนูออก ${g.excluded.length} รายการ (${[...new Set(g.excluded.map((x) => x.reason))].join(", ")})`] : []),
        ...g.warnings,
      ],
    },
  };
}
