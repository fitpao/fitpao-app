import "server-only";
import { createClient } from "@/lib/supabase/server";
import { builtinLib, libFromRows, matchExercise, type ExerciseLib } from "@/lib/exercises";

/** the shared library for a signed-in user (built-in list only if the table isn't there yet) */
export async function exerciseLibrary(): Promise<ExerciseLib> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("exercise_library").select("name, key, status, target:exercise_library!exercise_library_merged_into_fkey(name)").limit(5000);
  if (error || !data) return builtinLib();
  return libFromRows((data as unknown as { name: string; key: string; status: string; target: { name: string } | { name: string }[] | null }[])
    .map((r) => ({ ...r, target: Array.isArray(r.target) ? r.target[0]?.name ?? null : r.target?.name ?? null })));
}

/** after a trainer saves: new names join the library for everyone (the database checks the role and the limits) */
export async function addToLibrary(names: string[], lib?: ExerciseLib) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  // new names first, so a long program never crowds them out of the 30 a call
  const list = (lib ? [...unique.filter((n) => !matchExercise(lib, n)), ...unique] : unique).filter((n, i, a) => a.indexOf(n) === i).slice(0, 30);
  if (!list.length) return;
  const supabase = await createClient();
  await supabase.rpc("add_exercises", { p_names: list });
}
