"use server";

// Who plans the meals and supplements (README 6.43): the client asks one of their trainers, that trainer answers.
// The database functions check every rule; these only call them, tell people, and refresh the pages.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { safePath } from "@/lib/safe-path";
import { notify } from "@/lib/notify-onsite";
import { firstName } from "@/lib/meal-planner";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f-]{36}$/i;
const back = (path: string, key: "ok" | "error", msg: string) => redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`);
const clean = (m: string) => m.replace(/^.*?:\s*/, "").split("\n")[0];
const nameOf = async (id: string) => ((await createAdminClient().from("profiles").select("full_name").eq("id", id).maybeSingle()).data?.full_name as string | undefined) ?? "";

/** the client asks another of their trainers to plan */
export async function askMealPlanner(formData: FormData) {
  const me = await requireRole("client");
  const trainer = String(formData.get("trainer_id") ?? "");
  const path = safePath(formData.get("back"), "/client") ?? "/client/meals";
  if (!UUID.test(trainer)) back(path, "error", "เลือกเทรนเนอร์");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ask_meal_planner", { p_trainer: trainer });
  if (error) back(path, "error", clean(error.message));
  notify({ userId: trainer, kind: "meal_planner_ask", title: "คำขอวางแผนอาหาร", body: `${me.full_name} ขอให้คุณวางแผนอาหารและอาหารเสริมให้ ถ้ารับ คุณแก้แผนได้ และอีกฝั่งดูได้อย่างเดียว`, link: `/trainer/planner/${me.id}`, key: `planner-ask:${me.id}:${trainer}:${Date.now()}` });
  revalidatePath("/client", "layout");
  back(path, "ok", `ส่งคำขอถึง${firstName(await nameOf(trainer))}แล้ว ระหว่างรอ ผู้วางแผนเดิมดูแลต่อ`);
}

/** the client takes a waiting request back */
export async function withdrawMealPlanner(formData: FormData) {
  await requireRole("client");
  const path = safePath(formData.get("back"), "/client") ?? "/client/meals";
  const supabase = await createClient();
  await supabase.rpc("withdraw_meal_planner");
  revalidatePath("/client", "layout");
  back(path, "ok", "ยกเลิกคำขอแล้ว");
}

/** the trainer answers a client's request */
export async function answerMealPlanner(formData: FormData) {
  const me = await requireRole("trainer");
  const pick = String(formData.get("pick_id") ?? "");
  const accept = formData.get("accept") === "1";
  const path = safePath(formData.get("back"), "/trainer") ?? "/trainer";
  if (!UUID.test(pick)) back(path, "error", "ไม่มีคำขอนี้แล้ว");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("answer_meal_planner", { p_pick: pick, p_accept: accept });
  if (error) back(path, "error", clean(error.message));
  const r = data as { client_id: string; before: string | null };
  const who = me.full_name;
  notify(
    {
      userId: r.client_id, kind: "meal_planner_answer", link: "/client/meals", key: `planner-answer:${pick}`,
      title: accept ? "เปลี่ยนผู้วางแผนอาหารแล้ว" : "คำขอวางแผนอาหาร",
      body: accept ? `${who} รับวางแผนอาหารและอาหารเสริมให้คุณแล้ว แผนเดิมยังอยู่ ${who} จะปรับต่อจากนี้` : `${who} ยังไม่รับวางแผนอาหารให้ ผู้วางแผนเดิมดูแลต่อ`,
    },
    ...(accept && r.before ? [{ userId: r.before, kind: "meal_planner_moved", link: `/trainer/planner/${r.client_id}`, key: `planner-moved:${pick}`, title: "ลูกค้าเปลี่ยนผู้วางแผนอาหาร", body: `${await nameOf(r.client_id)} เลือกให้ ${who} วางแผนอาหารและอาหารเสริมแทน คุณยังดูแผนและการติ๊กได้ แต่แก้ไม่ได้` }] : []),
  );
  revalidatePath("/trainer", "layout");
  revalidatePath("/client", "layout");
  back(path, "ok", accept ? "รับวางแผนแล้ว คุณแก้แผนอาหารและอาหารเสริมของลูกค้าคนนี้ได้แล้ว" : "แจ้งลูกค้าแล้วว่ายังไม่รับ");
}
