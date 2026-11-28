// Getting-started guides (ทัวร์ลูกค้า / ทัวร์โค้ช): the rules; the live values come from guide_state(): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { guideDone, guideMissions, guideSwitch, guideVisible, nextMission, onMissionPath, parseGuideState, type ClientGuideState, type TrainerGuideState } from "./guide";

const C = "11111111-1111-4111-8111-111111111111";
const F = "22222222-2222-4222-8222-222222222222";

const client = (o: Partial<ClientGuideState> = {}): ClientGuideState => ({
  role: "client", hidden: false, coach: true, workouts: true, intake: false, set: false, checkin: false, meal: false, form: false, chat: false, ...o,
});
const coach = (o: Partial<TrainerGuideState> = {}): TrainerGuideState => ({
  role: "trainer", hidden: false, clients: 0, bank: false, plan: false, form: false, meal: false, chat: false,
  first_client: null, intake_client: null, pending_form: null, photo_client: null, ...o,
});

test("each role has its own switch", () => {
  assert.equal(guideSwitch("client"), "client_tour");
  assert.equal(guideSwitch("trainer"), "coach_tour");
});

test("guide_state() is parsed defensively", () => {
  for (const bad of [null, undefined, 1, "client", [], {}, { role: "admin" }]) assert.equal(parseGuideState(bad), null, JSON.stringify(bad));
  const c = parseGuideState({ role: "client", hidden: "yes", coach: 1, set: true, extra: "x" });
  assert.deepEqual(c, client({ coach: false, workouts: false, set: true }), "only true counts as true; unknown keys dropped");
  const t = parseGuideState({ role: "trainer", clients: "3", first_client: C, pending_form: "../../admin", photo_client: `${F}?x=1` });
  assert.ok(t && t.role === "trainer");
  assert.equal(t.clients, 3);
  assert.equal(t.first_client, C);
  assert.equal(t.pending_form, null, "ids that aren't uuids never reach a link");
  assert.equal(t.photo_client, null);
  assert.equal((parseGuideState({ role: "trainer", clients: -4 }) as TrainerGuideState).clients, 0);
  assert.equal((parseGuideState({ role: "trainer", clients: "abc" }) as TrainerGuideState).clients, 0);
});

test("client: 6 missions in order, done follows the data", () => {
  const ms = guideMissions(client());
  assert.deepEqual(ms.map((m) => m.key), ["intake", "set", "checkin", "meal", "form", "chat"]);
  assert.equal(guideDone(ms), 0);
  assert.equal(nextMission(ms)?.key, "intake");
  assert.equal(nextMission(ms)?.href, "/client/intake");
  const later = guideMissions(client({ intake: true, set: true }));
  assert.equal(guideDone(later), 2);
  assert.equal(nextMission(later)?.key, "checkin");
  assert.equal(nextMission(later)?.target, '[data-tour="checkin"]');
  const all = guideMissions(client({ intake: true, set: true, checkin: true, meal: true, form: true, chat: true }));
  assert.equal(guideDone(all), 6);
  assert.equal(nextMission(all), null);
});

test("client: waits for the coach instead of sending them somewhere empty", () => {
  const noCoach = guideMissions(client({ coach: false, workouts: false }));
  const by = Object.fromEntries(noCoach.map((m) => [m.key, m]));
  assert.match(by.set.wait ?? "", /โค้ช/);
  assert.match(by.chat.wait ?? "", /รหัสเชิญ/);
  assert.equal(by.intake.wait, null, "the assessment works without a coach");
  assert.equal(by.meal.wait, null);
  const noProgram = Object.fromEntries(guideMissions(client({ workouts: false })).map((m) => [m.key, m]));
  assert.match(noProgram.set.wait ?? "", /โปรแกรม/);
  assert.match(noProgram.checkin.wait ?? "", /โปรแกรม/);
  assert.equal(noProgram.chat.wait, null, "chat works once a coach is linked");
});

test("next mission skips what waits for someone else", () => {
  const noProgram = guideMissions(client({ workouts: false, intake: true }));
  assert.equal(nextMission(noProgram)?.key, "meal", "no program yet → send a meal photo meanwhile");
  const noCoach = guideMissions(client({ coach: false, workouts: false, intake: true, meal: true, form: true }));
  assert.equal(nextMission(noCoach)?.key, "set", "only waiting missions left → the first of them, with its wait text");
  assert.ok(nextMission(noCoach)?.wait);
  const fresh = guideMissions(coach());
  assert.equal(nextMission(fresh)?.key, "invite");
  const linkSent = fresh.map((m) => (m.key === "invite" ? { ...m, wait: "รอลูกค้าสมัคร" } : m));
  assert.equal(nextMission(linkSent)?.key, "bank", "link copied → add the bank account while waiting");
  const allWait = guideMissions(coach({ bank: true })).map((m) => (m.key === "invite" ? { ...m, wait: "รอลูกค้าสมัคร" } : m));
  assert.equal(nextMission(allWait)?.key, "invite");
});

test("coach: before the first client everything after the invite waits", () => {
  const ms = guideMissions(coach());
  assert.deepEqual(ms.map((m) => m.key), ["invite", "bank", "plan", "form", "meal", "chat"]);
  assert.equal(nextMission(ms)?.key, "invite");
  assert.equal(nextMission(ms)?.href, "/trainer");
  const by = Object.fromEntries(ms.map((m) => [m.key, m]));
  assert.equal(by.bank.wait, null, "the bank account can be added any time");
  for (const k of ["plan", "form", "meal", "chat"]) {
    assert.match(by[k].wait ?? "", /ลูกค้าคนแรก/, k);
    assert.equal(by[k].href, null, k);
  }
});

test("coach: links point at the real client, clip and photo", () => {
  const s = coach({ clients: 1, bank: true, first_client: C, intake_client: C });
  const by = Object.fromEntries(guideMissions(s).map((m) => [m.key, m]));
  assert.equal(by.invite.done, true);
  assert.equal(by.plan.href, `/trainer/clients/${C}/intake`, "an assessment waiting → approve it first");
  assert.equal(by.plan.path, `/trainer/clients/${C}`);
  assert.equal(by.plan.prefix, true);
  assert.equal(by.chat.href, `/trainer/chat/${C}`);
  assert.match(by.form.wait ?? "", /คลิป/);
  assert.match(by.meal.wait ?? "", /รูปอาหาร/);
  const ready = Object.fromEntries(guideMissions(coach({ clients: 2, first_client: C, pending_form: F, photo_client: C })).map((m) => [m.key, m]));
  assert.equal(ready.plan.href, `/trainer/clients/${C}`, "no assessment waiting → the client page");
  assert.equal(ready.form.href, `/trainer/form-checks/${F}`);
  assert.equal(ready.form.wait, null);
  assert.equal(ready.meal.href, `/trainer/clients/${C}`);
  assert.equal(ready.meal.target, '[data-tour="meal-reply"]');
});

test("spotlight only works on the mission's own pages", () => {
  assert.equal(onMissionPath({ path: "/client/workouts" }, "/client/workouts"), true);
  assert.equal(onMissionPath({ path: "/client/workouts" }, "/client/workouts/history"), false, "exact unless prefix");
  assert.equal(onMissionPath({ path: "/client/meals" }, "/client/workouts"), false);
  assert.equal(onMissionPath({ path: `/trainer/clients/${C}`, prefix: true }, `/trainer/clients/${C}/programs/new`), true);
  assert.equal(onMissionPath({ path: `/trainer/clients/${C}`, prefix: true }, `/trainer/clients/${C}`), true);
  assert.equal(onMissionPath({ path: `/trainer/clients/${C}`, prefix: true }, `/trainer/clients/${C}x`), false, "prefix stops at a path segment");
  assert.equal(onMissionPath({ path: null }, "/trainer"), false);
  assert.equal(onMissionPath(null, "/trainer"), false);
});

test("the guide shows while something is left and it isn't hidden", () => {
  assert.equal(guideVisible(null), false, "switch off → loadGuide gives null → nothing shows");
  assert.equal(guideVisible(client()), true);
  assert.equal(guideVisible(client({ hidden: true })), false);
  assert.equal(guideVisible(client({ intake: true, set: true, checkin: true, meal: true, form: true, chat: true })), false, "finished → card goes away");
  assert.equal(guideVisible(coach()), true);
  assert.equal(guideVisible(coach({ clients: 1, bank: true, plan: true, form: true, meal: true, chat: true })), false);
});
