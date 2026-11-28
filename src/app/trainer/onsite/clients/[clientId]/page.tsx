import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, ArrowLeft, ClipboardList, Pause, Play, Plus } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { ReferBox } from "@/components/wellness/refer-box";
import { athleteEnabled, getSwitches } from "@/lib/switches";
import { loadHealthContext, loadSupps } from "@/lib/supps-data";
import { SUPP_DAYS, TIMING } from "@/lib/supps";
import { setSupplementActive } from "@/actions/supplements";
import { SuppAddForm } from "@/components/supps/supp-manager";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, formatDateTime, formatThaiDate, todayISO } from "@/lib/dates";
import { leftText, packLabel } from "@/lib/onsite";
import { packsOf } from "@/lib/onsite-data";
import { livePack } from "@/lib/care";
import { healthForTrainer } from "@/lib/health-check-data";
import { ALLERGENS, DIETS, type Allergen, type Diet } from "@/lib/intake";
import { signedUrlMap } from "@/lib/storage";
import { giveMealFeedback } from "@/actions/meals";
import { PlannerBox } from "@/components/care/meal-planner";
import { loadPlannerState } from "@/lib/meal-planner";
import { AdminNotice } from "@/components/admin/notice";
import { HealthCheckBox } from "@/components/onsite/health-check";
import { Input } from "@/components/ui/field";
import { Badge, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { ButtonLink } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ลูกค้าที่ยิม" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PlanRow { id: string; title: string; start_date: string; end_date: string; target_calories: number | null; target_protein_g: number | null; target_carbs_g: number | null; target_fat_g: number | null; trainer_id: string }
interface LogRow { id: string; photo_path: string | null; client_note: string | null; trainer_feedback: string | null; created_at: string; meal: { name: string } | { name: string }[] | null }

/**
 * A client at the gym (README 6.26): their health answers (the shared PAR-Q+), and the meal plan. The trainer at the
 * gym writes the plan while the client has no online package running; otherwise the online coach does and this page
 * shows it read-only. Meal photos come here only while this trainer writes the plan; supplements follow the same rule.
 */
export default async function OnsiteClientPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("trainer");
  if (!(await getSwitches()).onsite) notFound();
  const [{ clientId }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(clientId)) notFound();
  const packs = (await packsOf({ trainer: me.id })).filter((k) => k.client_id === clientId);
  if (!packs.length) notFound();
  const today = todayISO();
  const here = `/trainer/onsite/clients/${clientId}`;
  const supabase = await createClient();
  const admin = createAdminClient();
  const [{ data: canPlan }, { data: canRead }, health, planner] = await Promise.all([
    supabase.rpc("can_plan_meals", { p_client: clientId }),
    supabase.rpc("is_onsite_trainer_of", { p_client: clientId }),
    healthForTrainer(me.id, [clientId]),
    loadPlannerState(supabase, clientId),
  ]);

  // meal plans: readable under RLS while this trainer has a pack running with the client
  const plans = canRead
    ? (((await supabase.from("meal_plans").select("id, title, start_date, end_date, target_calories, target_protein_g, target_carbs_g, target_fat_g, trainer_id").eq("client_id", clientId).gte("end_date", addDays(today, -30)).order("start_date", { ascending: false }).limit(6)).data ?? []) as PlanRow[])
    : [];
  const plan = plans.find((p) => p.start_date <= today && p.end_date >= today) ?? plans.filter((p) => p.start_date > today).at(-1) ?? plans[0] ?? null;
  const [author, food, logs] = await Promise.all([
    plan ? admin.from("profiles").select("full_name").eq("id", plan.trainer_id).maybeSingle().then((r) => r.data?.full_name as string | undefined) : Promise.resolve(undefined),
    // what the planner needs about food (only while this trainer writes the plan): read with the server key after the check above
    canPlan ? admin.from("client_intakes").select("diet, allergies, allergy_other, dislikes, meals_per_day, status").eq("client_id", clientId).maybeSingle().then((r) => r.data) : Promise.resolve(null),
    canPlan ? supabase.from("meal_logs").select("id, photo_path, client_note, trainer_feedback, created_at, meal:meals(name)").eq("client_id", clientId).gte("log_date", addDays(today, -13)).order("created_at", { ascending: false }).limit(30).then((r) => (r.data ?? []) as unknown as LogRow[]) : Promise.resolve([] as LogRow[]),
  ]);
  // supplements: readable under RLS while the pack runs; the health context for warnings only for the writer (server key)
  const [supps, suppHealth, athleteOn] = await Promise.all([
    canRead ? loadSupps(supabase, clientId, today) : Promise.resolve(null),
    canPlan ? loadHealthContext(admin, clientId) : Promise.resolve(null),
    athleteEnabled(),
  ]);
  const suppRows = supps?.withAdherence(false) ?? [];
  const active = suppRows.filter((x) => x.active);
  const stopped = suppRows.filter((x) => !x.active);
  const tot = active.reduce((a, x) => ({ due: a.due + x.week.due, taken: a.taken + x.week.taken }), { due: 0, taken: 0 });
  // photos: the storage folder rules are written for the online coach, so the links are signed with the server key here
  const urls = await signedUrlMap(admin, "meal-photos", logs.map((l) => l.photo_path));
  const client = packs[0].client;
  const first = client?.full_name.split(" ")[0] ?? "ลูกค้า";
  const live = packs.filter((k) => livePack(k, today));
  const auto = !!food && food.status !== "draft";
  const foodLine = food
    ? [
        food.diet ? DIETS[food.diet as Diet] : null,
        (food.allergies ?? []).length || food.allergy_other ? `แพ้ ${[...((food.allergies ?? []) as Allergen[]).map((a) => ALLERGENS[a]), food.allergy_other].filter(Boolean).join(", ")}` : "ไม่แพ้อาหาร",
        food.dislikes ? `ไม่ทาน ${food.dislikes}` : null,
        food.meals_per_day ? `${food.meals_per_day} มื้อต่อวัน` : null,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href="/trainer/onsite" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink"><ArrowLeft size={16} aria-hidden /> เทรนที่ยิม</Link>
      <PageHeader
        title={client?.full_name || "ลูกค้า"}
        description={live.length ? live.map((k) => `${packLabel(k)} · ${k.kind === "monthly" ? "วันละ 1 ครั้ง" : leftText(k, k.used)} · หมด ${formatThaiDate(k.expires_on!, "short")}`).join(" / ") : "แพ็กหมดแล้ว"}
        action={<div className="flex flex-wrap gap-2"><ButtonLink href={`/trainer/chat/gym/${clientId}`} variant="secondary" size="sm"><MessageCircle size={16} aria-hidden /> แชท</ButtonLink><ButtonLink href={`/trainer/onsite/assess/${clientId}`} variant="secondary" size="sm"><ClipboardList size={16} aria-hidden /> ทดสอบสมรรถภาพ</ButtonLink></div>}
      />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <HealthCheckBox info={health.get(clientId)} back={here} />
      <ReferBox trainerId={me.id} clientId={clientId} clientName={client?.full_name ?? "ลูกค้า"} back={here} />

      {/* one planner for meals and supplements (README 6.43): a request from the client to accept, or who plans */}
      <PlannerBox s={planner} me={me.id} clientName={client?.full_name ?? "ลูกค้า"} back={here} />
      <Panel id="meals">
        <PanelHeader
          title="แผนอาหาร"
          action={canPlan ? (
            <div className="flex flex-wrap justify-end gap-2">
              {auto && <ButtonLink href={`${here}/meals/new?auto=1`} variant="secondary" size="sm">ร่างจากแบบประเมิน</ButtonLink>}
              <ButtonLink href={`${here}/meals/new`} size="sm"><Plus size={16} aria-hidden /> สร้างแผนใหม่</ButtonLink>
            </div>
          ) : undefined}
        />
        <div className="flex flex-col gap-2 p-4 text-[15px]">
          {plan ? (
            <div>
              <p className="text-sm text-muted">{plan.title} · {formatThaiDate(plan.start_date)}–{formatThaiDate(plan.end_date)}{author ? ` · โดย ${author}` : ""}</p>
              {plan.target_calories != null && (
                <p className="num text-lg font-semibold">{plan.target_calories.toLocaleString("th-TH")} kcal <span className="text-sm font-normal text-muted">· P{plan.target_protein_g ?? "-"} C{plan.target_carbs_g ?? "-"} F{plan.target_fat_g ?? "-"}</span></p>
              )}
            </div>
          ) : (
            <p className="text-muted">ยังไม่มีแผนอาหาร{canPlan ? (auto ? ` ร่างจากแบบประเมินของ${first}ได้เลย (ตัดอาหารที่แพ้และไม่ทานออกให้)` : ` ${first}ยังไม่ได้ตั้งเป้าหมายในแบบประเมิน สร้างแผนเองได้`) : ""}</p>
          )}
          {canPlan && foodLine && <p className="text-sm"><span className="text-muted">อาหาร:</span> {foodLine}</p>}
          {canPlan ? (
            <p className="text-xs text-muted">คุณเป็นผู้จัดแผนอาหารและอาหารเสริมของ{first} {first}เห็นในเมนูอาหารและส่งรูปที่กินให้คุณดูด้านล่าง</p>
          ) : canRead ? (
            <p className="text-sm text-muted">ดูได้อย่างเดียว (ผู้วางแผน: {planner?.planner?.name ?? "โค้ชออนไลน์"})</p>
          ) : (
            <p className="text-sm text-muted">แพ็กกับ{first}หมดแล้ว ดูแผนอาหารได้อีกครั้งเมื่อมีแพ็กใหม่</p>
          )}
        </div>
      </Panel>

      {canPlan && (
        <Panel>
          <PanelHeader title="รูปอาหารที่ลูกค้าส่ง" action={<span className="text-xs text-muted">14 วันล่าสุด</span>} />
          {logs.length === 0 ? (
            <p className="p-4 text-[15px] text-muted">ยังไม่มีรูป</p>
          ) : (
            <ul className="divide-y divide-line">
              {logs.map((l) => {
                const meal = Array.isArray(l.meal) ? l.meal[0] : l.meal;
                return (
                  <li key={l.id} className="flex gap-3 p-4">
                    {l.photo_path && urls[l.photo_path] ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed URL
                      <img src={urls[l.photo_path]} alt={meal?.name ?? "รูปอาหาร"} className="size-20 shrink-0 rounded-md object-cover" />
                    ) : (
                      <div className="size-20 shrink-0 rounded-md bg-surface-2" />
                    )}
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">{meal?.name ?? "มื้อนอกแผน"}</p>
                      <p className="text-muted">{formatDateTime(l.created_at)}{l.client_note ? ` — ${l.client_note}` : ""}</p>
                      {l.trainer_feedback ? (
                        <p className="mt-2 rounded-md bg-brand-soft px-2.5 py-1.5">{l.trainer_feedback}</p>
                      ) : (
                        <form action={giveMealFeedback} className="mt-2 flex gap-2">
                          <input type="hidden" name="log_id" value={l.id} />
                          <input type="hidden" name="client_id" value={clientId} />
                          <Input name="feedback" placeholder="คอมเมนต์ เช่น โปรตีนน้อยไป เพิ่มไข่ 2 ฟอง" required maxLength={2000} className="h-9 text-sm" aria-label="คอมเมนต์รูปอาหาร" />
                          <SubmitButton size="sm" pendingText="…">ส่ง</SubmitButton>
                        </form>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}

      {/* อาหารเสริม: one list for both sides, written by whoever writes the meal plan (README 6.26) */}
      {canRead && (
        <Panel>
          <PanelHeader title="อาหารเสริม" action={tot.due > 0 ? <span className="num text-sm text-muted">7 วันที่ผ่านมา ทาน {tot.taken}/{tot.due}</span> : undefined} />
          {active.length === 0 ? (
            <p className="p-4 text-[15px] text-muted">ยังไม่มีรายการ{canPlan ? " เพิ่มด้านล่าง ลูกค้าจะเห็นเป็นเช็กลิสต์ในเมนู อาหารเสริม" : ""}</p>
          ) : (
            <ul className="divide-y divide-line">
              {active.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{x.name} <span className="font-normal text-muted">{x.dose}</span></p>
                    <p className="text-sm text-muted">{TIMING[x.timing]} · {SUPP_DAYS[x.days]} · เริ่ม {formatThaiDate(x.since)}{x.note ? ` · ${x.note}` : ""}</p>
                  </div>
                  {x.week.due ? <Badge tone={x.week.taken / x.week.due >= 0.8 ? "green" : x.week.taken / x.week.due >= 0.5 ? "yellow" : "red"}><span className="num">ทาน {x.week.taken}/{x.week.due}</span></Badge> : <Badge>ยังไม่ถึงวันทาน</Badge>}
                  {canPlan && (
                    <form action={setSupplementActive}>
                      <input type="hidden" name="supplement_id" value={x.id} />
                      <input type="hidden" name="client_id" value={clientId} />
                      <input type="hidden" name="active" value="false" />
                      <button type="submit" className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-surface-2 hover:text-ink"><Pause size={14} aria-hidden /> หยุด</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canPlan && stopped.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {stopped.map((x) => (
                <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-muted">
                  <span className="min-w-0 flex-1 truncate">หยุดแล้ว: {x.name} · {x.dose}{x.stopped_on ? ` · ${formatThaiDate(x.stopped_on)}` : ""}</span>
                  <form action={setSupplementActive}>
                    <input type="hidden" name="supplement_id" value={x.id} />
                    <input type="hidden" name="client_id" value={clientId} />
                    <input type="hidden" name="active" value="true" />
                    <button type="submit" className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2 hover:text-ink"><Play size={14} aria-hidden /> ใช้ต่อ</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {canPlan ? (
            <div className="border-t border-line">
              <SuppAddForm clientId={clientId} health={suppHealth} athleteOn={athleteOn} onsite />
              <p className="border-t border-line px-4 py-3 text-xs text-muted">เฉพาะอาหารเสริมทั่วไปที่ซื้อได้เอง ยา ฮอร์โมน และสารควบคุมใส่ไม่ได้ ระบบตรวจทั้งในหน้านี้และในฐานข้อมูล</p>
            </div>
          ) : (
            <p className="border-t border-line px-4 py-3 text-sm text-muted">โค้ชออนไลน์เป็นผู้แนะนำอาหารเสริมระหว่างที่{first}มีแพ็กเกจออนไลน์ คุณดูได้อย่างเดียว</p>
          )}
        </Panel>
      )}
    </div>
  );
}
