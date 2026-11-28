// One home for online and onsite clients (README 6.26): the assessment and PAR-Q+ are shared, the meal plan comes from
// the online coach while an online package runs and otherwise from a trainer at the gym (database: can_plan_meals),
// and the phone tab bar shows what this client uses.
import { sessionsLeft, type PackLike } from "@/lib/onsite";

/** a paid pack the client can still book from (for what the home page shows; access is decided by the database) */
export const livePack = (k: PackLike & { used: number }, today: string) =>
  k.status === "paid" && sessionsLeft(k, k.used) > 0 && !!k.expires_on && k.expires_on >= today;

export interface ClientUse {
  /** has an online coach (coaching relationship) */ online: boolean;
  /** has a paid pack or sessions at the gym */ gym: boolean;
  /** admin switches */ onsite: boolean; find: boolean;
}

/** the client's pages in the phone tab bar (five slots): home, what they use, account. Everything else is on home. */
export function clientTabs(u: ClientUse): string[] {
  const gym = u.onsite && u.gym;
  const middle = u.online && gym
    ? ["/client/workouts", "/client/chat", "/client/onsite"]
    : u.online
      ? ["/client/workouts", "/client/meals", "/client/chat"]
      : gym
        ? ["/client/meals", "/client/onsite", "/client/chat"] // chat with the trainer at the gym (README 6.45); หาเทรนเนอร์ stays on home
        : ["/client/meals", ...(u.onsite && u.find ? ["/client/find"] : [])]; // nothing bought yet: no ฝึก (no coach to plan it)
  return ["/client", ...middle, "/client/account"];
}

/** where a meal plan came from, for the label the client sees */
export const planSide = (planTrainerId: string | null | undefined, coachId: string | null | undefined): "online" | "onsite" =>
  planTrainerId && planTrainerId === coachId ? "online" : "onsite";
