// Day states for the week views (barbell, mini week, coach timeline)
export type DayState = "done" | "missed" | "today" | "upcoming" | "rest" | "none";

/** สรุปสถานะรายวันจากรายการ workout ของสัปดาห์ */
export function weekStates(
  week: string[],
  today: string,
  workouts: { scheduled_date: string; is_rest_day: boolean; done: boolean }[],
): { date: string; state: DayState }[] {
  return week.map((date) => {
    const items = workouts.filter((w) => w.scheduled_date === date);
    const training = items.filter((w) => !w.is_rest_day);
    if (items.length === 0) return { date, state: "none" };
    if (training.length === 0) return { date, state: "rest" };
    if (training.every((w) => w.done)) return { date, state: "done" };
    if (date < today) return { date, state: "missed" };
    return { date, state: date === today ? "today" : "upcoming" };
  });
}

export interface WeekTrainSummary { done: number; total: number; left: number; missed: number; note: string }
/**
 * ฝึกสัปดาห์นี้ (README 6.42): how many training days are done out of the week's, and one short line on what's next.
 * `left` counts today (if not done yet) and the days still to come — a missed day can't be made up, so it isn't "left".
 */
export function weekTrainSummary(days: { date: string; state: DayState }[]): WeekTrainSummary {
  const total = days.filter((d) => d.state !== "rest" && d.state !== "none").length;
  const done = days.filter((d) => d.state === "done").length;
  const missed = days.filter((d) => d.state === "missed").length;
  const left = days.filter((d) => d.state === "today" || d.state === "upcoming").length;
  const todayDue = days.some((d) => d.state === "today");
  const note =
    total === 0 ? "" :
    done === total ? "ครบทุกวันแล้ว เก่งมาก" :
    left === 0 ? "ไว้ลุยต่อสัปดาห์หน้า" :
    todayDue ? (left > 1 ? `วันนี้ถึงคิวฝึก · เหลืออีก ${left} วัน` : "วันนี้ถึงคิวฝึก · วันสุดท้ายของสัปดาห์") :
    `เหลืออีก ${left} วัน`;
  return { done, total, left, missed, note };
}
