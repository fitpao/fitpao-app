import "server-only";
import { createClient } from "@/lib/supabase/server";
import { builtinLib, libFromRows, matchExercise, type ExerciseLib } from "@/lib/exercises";

/** the shared library for a signed-in user (built-in list only if the table isn't there yet) */
export async function exerciseLibrary(): Promise<ExerciseLib> {
  const supabase = await createClient();
  // merged_into points back into this same table; PostgREST can't embed that (it sees both directions and refuses
  // the whole query), so the merge target's name is looked up from the rows we already have
  const { data, error } = await supabase.from("exercise_library").select("id, name, key, status, merged_into").limit(5000);
  if (error || !data) return builtinLib();
  const rows = data as { id: string; name: string; key: string; status: string; merged_into: string | null }[];
  const nameOf = new Map(rows.map((r) => [r.id, r.name]));
  return libFromRows(rows.map((r) => ({ name: r.name, key: r.key, status: r.status, target: r.merged_into ? nameOf.get(r.merged_into) ?? null : null })));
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
