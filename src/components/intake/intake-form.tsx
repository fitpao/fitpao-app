"use client";

// Client intake in two steps: 1) PAR-Q+ health screening  2) body, goals, schedule and food.
// The screening shown here is only a preview; the database computes the real one from the saved answers.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, FileText, Plus, ShieldAlert, X } from "lucide-react";
import { saveIntakeGoals, saveIntakeHealth, submitIntake } from "@/actions/intake";
import { uploadToBucket } from "@/lib/upload";
import {
  ACTIVITY, ALLERGENS, CONDITION_TAGS, DIETS, EQUIPMENT, EXPERIENCE, GOALS, INJURY_AREAS, PARQ_QUESTIONS, screen,
  type Activity, type Allergen, type Diet, type Equipment, type Experience, type Goal, type InjuryArea,
} from "@/lib/intake";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select, Textarea } from "@/components/ui/field";
import type { ClientIntake } from "@/types/db";

const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm ${on ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface hover:bg-surface-2"}`;

function YesNo({ value, onChange, name }: { value: boolean; onChange: (v: boolean) => void; name: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="flex shrink-0 gap-1.5">
      {[false, true].map((v) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={chip(value === v)}>
          {v ? "ใช่" : "ไม่ใช่"}
        </button>
      ))}
    </div>
  );
}

const SCREEN_TEXT = {
  clearance: { title: "ต้องมีใบรับรองแพทย์ก่อนเริ่มฝึก", body: "โค้ชจะยังไม่เริ่มโปรแกรมจนกว่าจะได้รับใบรับรองว่าออกกำลังกายได้ แนบไฟล์ด้านล่าง หรือส่งให้โค้ชทางแชท" },
  review: { title: "โค้ชจะตรวจข้อมูลสุขภาพก่อนจัดแผน", body: "โปรแกรมจะปรับความหนักให้เหมาะกับโรคประจำตัวหรือยาที่ทาน" },
  adjusted: { title: "โปรแกรมจะเลี่ยงท่าที่กดส่วนที่บาดเจ็บ", body: "โค้ชจะเลือกท่าทดแทนให้" },
  clear: { title: "พร้อมเริ่มออกกำลังกาย", body: "ตอบ “ไม่ใช่” ทุกข้อ เริ่มจากความหนักที่เหมาะกับระดับของคุณ" },
} as const;

/** reviewHealth: open on the health step (a coach asked for an update, or 12 months passed) */
export function IntakeForm({ userId, initial, reviewHealth = false }: { userId: string; initial: ClientIntake | null; reviewHealth?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(initial?.health_done_at && !reviewHealth ? 2 : 1);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  // ---- step 1
  const [parq, setParq] = useState<boolean[]>(initial?.parq ?? [false, false, false, false, false, false, false]);
  const [tags, setTags] = useState<string[]>(initial?.condition_tags ?? []);
  const [conditions, setConditions] = useState(initial?.conditions ?? "");
  const [medications, setMedications] = useState(initial?.medications ?? "");
  const [surgeries, setSurgeries] = useState(initial?.surgeries ?? "");
  const [pregnant, setPregnant] = useState(initial?.pregnant ?? false);
  const [injuries, setInjuries] = useState<{ area: InjuryArea; note: string }[]>((initial?.injuries ?? []) as { area: InjuryArea; note: string }[]);
  const [files, setFiles] = useState<{ path: string; name: string }[]>(initial?.medical_files ?? []);
  const [emName, setEmName] = useState(initial?.emergency_name ?? "");
  const [emPhone, setEmPhone] = useState(initial?.emergency_phone ?? "");
  const [truthful, setTruthful] = useState(!!initial?.consent_at);
  const [consent, setConsent] = useState(!!initial?.consent_at);
  const preview = screen({ parq, pregnant, injuries });

  // ---- step 2
  const [sex, setSex] = useState<"male" | "female">(initial?.sex ?? "male");
  const [age, setAge] = useState(String(initial?.age ?? ""));
  const [height, setHeight] = useState(initial?.height_cm ? String(Number(initial.height_cm)) : "");
  const [weight, setWeight] = useState(initial?.weight_kg ? String(Number(initial.weight_kg)) : "");
  const [bodyFat, setBodyFat] = useState(initial?.body_fat_pct != null ? String(Number(initial.body_fat_pct)) : "");
  const [bmr, setBmr] = useState(initial?.bmr_kcal ? String(initial.bmr_kcal) : "");
  const [activity, setActivity] = useState<Activity>((initial?.activity as Activity) ?? "light");
  const [goal, setGoal] = useState<Goal>((initial?.goal as Goal) ?? "fat_loss");
  const [experience, setExperience] = useState<Experience>((initial?.experience as Experience) ?? "beginner");
  const [days, setDays] = useState(initial?.days_per_week ?? 3);
  const [session, setSession] = useState<45 | 60 | 75>((initial?.session_min as 45 | 60 | 75) ?? 60);
  const [equipment, setEquipment] = useState<Equipment>((initial?.equipment as Equipment) ?? "gym");
  const [diet, setDiet] = useState<Diet>((initial?.diet as Diet) ?? "omni");
  const [allergies, setAllergies] = useState<Allergen[]>((initial?.allergies ?? []) as Allergen[]);
  const [allergyOther, setAllergyOther] = useState(initial?.allergy_other ?? "");
  const [dislikes, setDislikes] = useState(initial?.dislikes ?? "");
  const [meals, setMeals] = useState<3 | 4 | 5>((initial?.meals_per_day as 3 | 4 | 5) ?? 4);

  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const num = (v: string) => (v.trim() === "" ? null : Number(v));

  async function addFiles(list: FileList | null) {
    const picked = [...(list ?? [])].slice(0, 10 - files.length);
    for (const f of picked) {
      if (!["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"].includes(f.type)) return setError("แนบได้เฉพาะ PDF หรือรูปภาพ");
      if (f.size > 20 * 1024 * 1024) return setError("ไฟล์ใหญ่เกิน 20 MB");
    }
    try {
      const added = await Promise.all(picked.map(async (f) => ({ path: await uploadToBucket("medical-docs", userId, f, f.type === "application/pdf" ? "pdf" : f.type.split("/")[1]), name: f.name.slice(0, 120) })));
      setFiles((xs) => [...xs, ...added]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
    }
  }

  function saveHealth() {
    start(async () => {
      const res = await saveIntakeHealth({
        parq, condition_tags: tags, conditions, medications, surgeries, pregnant, injuries, medical_files: files,
        emergency_name: emName, emergency_phone: emPhone, truthful: truthful as true, consent: consent as true,
      });
      if (!res.ok) return setError(res.error);
      setError(null);
      setStep(2);
      window.scrollTo({ top: 0 });
      router.refresh();
    });
  }

  function saveGoalsAndSubmit() {
    const n = { age: num(age), height: num(height), weight: num(weight), fat: num(bodyFat), bmr: num(bmr) };
    if ([n.age, n.height, n.weight].some((v) => v == null || Number.isNaN(v))) return setError("กรอกอายุ ส่วนสูง และน้ำหนัก");
    if ([n.fat, n.bmr].some((v) => v != null && Number.isNaN(v))) return setError("ตัวเลขไม่ถูกต้อง");
    start(async () => {
      const res = await saveIntakeGoals({
        sex, age: n.age!, height_cm: n.height!, weight_kg: n.weight!, body_fat_pct: n.fat, bmr_kcal: n.bmr, activity, goal, experience,
        days_per_week: days, session_min: session, equipment, diet, allergies, allergy_other: allergyOther, dislikes, meals_per_day: meals,
      });
      if (!res.ok) return setError(res.error);
      const sent = await submitIntake();
      if (!sent.ok) return setError(sent.error);
      setError(null);
      router.push("/client?intake=sent");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <ol className="grid grid-cols-2 gap-2" aria-label="ขั้นตอน">
        {(["สุขภาพ (PAR-Q+)", "เป้าหมายและตารางฝึก"] as const).map((label, i) => {
          const n = (i + 1) as 1 | 2;
          const done = n === 1 ? !!initial?.health_done_at : initial?.status !== "draft" && !!initial?.submitted_at;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => (n === 1 || initial?.health_done_at) && setStep(n)}
                aria-current={step === n ? "step" : undefined}
                className={`flex w-full items-center gap-2 rounded-md border px-3 py-2.5 text-left text-sm ${step === n ? "border-brand bg-brand-soft font-medium text-brand-ink" : "border-line bg-surface"}`}
              >
                <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${done ? "bg-green text-on-accent" : "bg-surface-2"}`}>{done ? <Check size={14} /> : n}</span>
                {label}
              </button>
            </li>
          );
        })}
      </ol>

      {step === 1 ? (
        <section className="flex flex-col gap-5 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 md:p-5">
          <p className="text-sm text-muted">ตอบตามจริง ข้อมูลนี้ใช้ดูแลความปลอดภัยของคุณ เห็นเฉพาะคุณและโค้ช แบบประเมินนี้ไม่ใช่การวินิจฉัยโรค</p>
          <ol className="flex flex-col divide-y divide-line">
            {PARQ_QUESTIONS.map((q, i) => (
              <li key={i} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="text-[15px]"><span className="num mr-1.5 text-muted">{i + 1}.</span>{q}</span>
                <YesNo name={`ข้อ ${i + 1}`} value={parq[i]} onChange={(v) => setParq((xs) => xs.map((x, k) => (k === i ? v : x)))} />
              </li>
            ))}
          </ol>

          {(parq[0] || parq[3]) && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">โรคประจำตัว</span>
              <div className="flex flex-wrap gap-2">
                {CONDITION_TAGS.map((t) => <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => setTags((xs) => toggle(xs, t))} className={chip(tags.includes(t))}>{t}</button>)}
              </div>
              <Textarea value={conditions} onChange={(e) => setConditions(e.target.value)} maxLength={1000} placeholder="รายละเอียดเพิ่มเติม เช่น เป็นมานานเท่าไร คุมได้ดีไหม" />
            </div>
          )}
          {parq[4] && (
            <Label>
              ยาที่ทานประจำ
              <Textarea value={medications} onChange={(e) => setMedications(e.target.value)} maxLength={1000} placeholder="ชื่อยา และใช้รักษาอะไร" />
            </Label>
          )}
          <Label>
            เคยผ่าตัด หรือมีประวัติอื่นที่โค้ชควรรู้ <span className="font-normal text-muted">(ไม่บังคับ)</span>
            <Textarea value={surgeries} onChange={(e) => setSurgeries(e.target.value)} maxLength={1000} className="min-h-14" />
          </Label>
          <label className="flex items-center gap-2.5 text-[15px]">
            <input type="checkbox" checked={pregnant} onChange={(e) => setPregnant(e.target.checked)} className="size-4" /> ตั้งครรภ์ หรือคลอดบุตรภายใน 12 เดือน
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">อาการบาดเจ็บที่ยังมีอยู่ <span className="font-normal text-muted">(ถ้ามี)</span></legend>
            {injuries.map((inj, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Select value={inj.area} onChange={(e) => setInjuries((xs) => xs.map((x, k) => (k === i ? { ...x, area: e.target.value as InjuryArea } : x)))} aria-label={`ตำแหน่งที่ ${i + 1}`} className="w-40">
                  {Object.entries(INJURY_AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                <Input value={inj.note} onChange={(e) => setInjuries((xs) => xs.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} maxLength={200} placeholder="อาการ เช่น ปวดเวลานั่งยอง" aria-label={`อาการที่ ${i + 1}`} className="min-w-48 flex-1" />
                <button type="button" onClick={() => setInjuries((xs) => xs.filter((_, k) => k !== i))} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label={`ลบรายการที่ ${i + 1}`}><X size={16} /></button>
              </div>
            ))}
            {injuries.length < 7 && (
              <button type="button" onClick={() => setInjuries((xs) => [...xs, { area: "knee", note: "" }])} className="inline-flex items-center gap-1.5 self-start rounded-full px-2 py-1 text-sm font-medium text-brand-ink hover:bg-brand-soft">
                <Plus size={14} /> เพิ่มอาการบาดเจ็บ
              </button>
            )}
          </fieldset>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">ใบรับรองแพทย์ / ผลตรวจ <span className="font-normal text-muted">(PDF หรือรูป ไม่เกิน 10 ไฟล์)</span></span>
            {files.map((f, i) => (
              <span key={f.path} className="flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm">
                <FileText size={16} className="shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button type="button" onClick={() => setFiles((xs) => xs.filter((_, k) => k !== i))} aria-label={`เอา ${f.name} ออก`}><X size={16} /></button>
              </span>
            ))}
            <input ref={fileInput} type="file" aria-hidden multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" className="sr-only" tabIndex={-1} onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            {files.length < 10 && <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => fileInput.current?.click()}><Plus size={14} /> แนบไฟล์</Button>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Label>
              ผู้ติดต่อฉุกเฉิน
              <Input value={emName} onChange={(e) => setEmName(e.target.value)} maxLength={80} placeholder="ชื่อ และความสัมพันธ์" />
            </Label>
            <Label>
              เบอร์โทรฉุกเฉิน
              <Input value={emPhone} onChange={(e) => setEmPhone(e.target.value)} inputMode="tel" maxLength={20} className="num" />
            </Label>
          </div>

          <div className={`flex gap-3 rounded-md px-3.5 py-3 text-sm ${preview.level === "clearance" ? "bg-red-soft" : preview.level === "clear" ? "bg-green-soft" : "bg-yellow-soft"}`} role="status">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
            <span><b className="font-medium">{SCREEN_TEXT[preview.level].title}</b>{preview.reasons.length > 0 && ` (${preview.reasons.join(", ")})`} — {SCREEN_TEXT[preview.level].body}</span>
          </div>

          <div className="rounded-md border border-line bg-surface-2 px-3.5 py-3 text-sm leading-6">
            <b className="font-medium">คำเตือนด้านสุขภาพ</b> บริการนี้เป็นการโค้ชด้านการออกกำลังกายและอาหาร ไม่ใช่คำแนะนำทางการแพทย์
            โค้ชไม่สั่งหรือปรับยา ผลตรวจหรืออาการผิดปกติต้องพบแพทย์ เจ็บหน้าอก หายใจลำบาก หรือหน้ามืดระหว่างฝึก ให้หยุดทันทีและโทร 1669{" "}
            <Link href="/legal/disclaimer" target="_blank" className="font-medium text-brand-ink underline underline-offset-4">อ่านทั้งหมด</Link>
          </div>
          <label className="flex items-start gap-2.5 text-[15px]">
            <input type="checkbox" checked={truthful} onChange={(e) => setTruthful(e.target.checked)} className="mt-1 size-4 shrink-0" />
            ข้อมูลข้างต้นเป็นความจริงและครบถ้วน และฉันรับทราบคำเตือนด้านสุขภาพแล้ว
          </label>
          <label className="flex items-start gap-2.5 text-[15px]">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4 shrink-0" />
            <span>
              ฉันยินยอมให้ฟิตเป้าเก็บข้อมูลสุขภาพนี้ และให้โค้ชที่ดูแลฉันใช้เพื่อวางแผนการฝึกและอาหาร ข้อมูลเก็บที่เซิร์ฟเวอร์ในสิงคโปร์
              และถอนความยินยอมได้ทุกเมื่อที่หน้าบัญชี{" "}
              <Link href="/legal/health" target="_blank" className="font-medium text-brand-ink underline underline-offset-4">รายละเอียดความยินยอม</Link>
            </span>
          </label>
          <FormError message={error} />
          <Button onClick={saveHealth} disabled={busy} size="lg" className="self-start">{busy ? "กำลังบันทึก…" : "บันทึก แล้วไปต่อ"}</Button>
        </section>
      ) : (
        <section className="flex flex-col gap-5 rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] p-4 md:p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Label>
              เพศ
              <Select value={sex} onChange={(e) => setSex(e.target.value as "male" | "female")}>
                <option value="male">ชาย</option>
                <option value="female">หญิง</option>
              </Select>
            </Label>
            <Label>อายุ (ปี)<Input inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} className="num" /></Label>
            <Label>ส่วนสูง (cm)<Input inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} className="num" /></Label>
            <Label>น้ำหนัก (kg)<Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} className="num" /></Label>
            <Label hint="ถ้ารู้จาก InBody">ไขมัน (%) <Input inputMode="decimal" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} className="num" /></Label>
            <Label hint="ถ้ามีในใบผล InBody">BMR (kcal)<Input inputMode="numeric" value={bmr} onChange={(e) => setBmr(e.target.value)} className="num" /></Label>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">เป้าหมาย</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(GOALS) as Goal[]).map((k) => (
                <button key={k} type="button" aria-pressed={goal === k} onClick={() => setGoal(k)} className={`rounded-md border px-3.5 py-2.5 text-left ${goal === k ? "border-brand bg-brand-soft" : "border-line hover:bg-surface-2"}`}>
                  <span className={`block font-medium ${goal === k ? "text-brand-ink" : ""}`}>{GOALS[k].label}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3">
            <Label>
              กิจกรรมประจำวัน
              <Select value={activity} onChange={(e) => setActivity(e.target.value as Activity)}>
                {(Object.keys(ACTIVITY) as Activity[]).map((k) => <option key={k} value={k}>{ACTIVITY[k].label} · {ACTIVITY[k].hint}</option>)}
              </Select>
            </Label>
            <Label>
              ประสบการณ์ฝึก
              <Select value={experience} onChange={(e) => setExperience(e.target.value as Experience)}>
                {(Object.keys(EXPERIENCE) as Experience[]).map((k) => <option key={k} value={k}>{EXPERIENCE[k]}</option>)}
              </Select>
            </Label>
            <Label>
              อุปกรณ์
              <Select value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment)}>
                {(Object.keys(EQUIPMENT) as Equipment[]).map((k) => <option key={k} value={k}>{EQUIPMENT[k]}</option>)}
              </Select>
            </Label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">ฝึกได้กี่วันต่อสัปดาห์</legend>
              <div className="flex flex-wrap gap-2">{[2, 3, 4, 5, 6].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={chip(days === d)}>{d} วัน</button>)}</div>
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">เวลาต่อครั้ง</legend>
              <div className="flex flex-wrap gap-2">{([45, 60, 75] as const).map((m) => <button key={m} type="button" aria-pressed={session === m} onClick={() => setSession(m)} className={chip(session === m)}>{m} นาที</button>)}</div>
            </fieldset>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Label>
              รูปแบบการทาน
              <Select value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                {(Object.keys(DIETS) as Diet[]).map((k) => <option key={k} value={k}>{DIETS[k]}</option>)}
              </Select>
            </Label>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">ทานวันละกี่มื้อ</legend>
              <div className="flex gap-2">{([3, 4, 5] as const).map((m) => <button key={m} type="button" aria-pressed={meals === m} onClick={() => setMeals(m)} className={chip(meals === m)}>{m} มื้อ</button>)}</div>
            </fieldset>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">แพ้อาหาร</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ALLERGENS) as Allergen[]).map((a) => <button key={a} type="button" aria-pressed={allergies.includes(a)} onClick={() => setAllergies((xs) => toggle(xs, a))} className={chip(allergies.includes(a))}>{ALLERGENS[a]}</button>)}
            </div>
            <Input value={allergyOther} onChange={(e) => setAllergyOther(e.target.value)} maxLength={200} placeholder="แพ้อย่างอื่น เช่น มะม่วง (คั่นด้วยจุลภาค)" aria-label="แพ้อาหารอื่น ๆ" />
          </fieldset>
          <Label>
            อาหารที่ไม่ทาน / ไม่ชอบ
            <Input value={dislikes} onChange={(e) => setDislikes(e.target.value)} maxLength={300} placeholder="เช่น ผักชี, เห็ด" />
          </Label>

          <FormError message={error} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setStep(1)}>ย้อนกลับ</Button>
            <Button onClick={saveGoalsAndSubmit} disabled={busy} size="lg">{busy ? "กำลังส่ง…" : "ส่งให้โค้ช"}</Button>
          </div>
        </section>
      )}
    </div>
  );
}
