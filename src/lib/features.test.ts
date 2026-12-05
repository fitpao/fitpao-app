// Feature switches (the rules; the live values come from feature_switches): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { canSell, DEFAULT_SWITCHES, effectiveSwitches, isSwitchKey, SWITCH_INFO, SWITCH_KEYS, tiersFor } from "./features";
import { planDrugMessage, planError, restrictedMessage } from "./supps";

test("athlete switch decides what is on sale", () => {
  assert.equal(DEFAULT_SWITCHES.athlete, true, "starts the way the app ran before switches");
  assert.deepEqual(tiersFor({ athlete: true }), ["standard", "athlete"]);
  assert.equal(canSell("athlete", { athlete: true }), true);
  assert.deepEqual(tiersFor({ athlete: false }), ["standard"]);
  assert.equal(canSell("standard", { athlete: false }), true);
  assert.equal(canSell(null, { athlete: false }), true, "packages without a tier are standard");
  assert.equal(canSell("athlete", { athlete: false }), false, "checkout refuses athlete packages while off");
});

test("only known switches can be set", () => {
  assert.deepEqual(SWITCH_KEYS, ["athlete", "client_tour", "coach_tour", "onsite", "find", "gyms", "quests", "ads", "wellness_physio", "wellness_diet", "wellness_massage", "wellness_yoga", "home_groups", "trainer_v2"]);
  for (const k of SWITCH_KEYS.filter((k) => k.startsWith("wellness_"))) assert.equal(DEFAULT_SWITCHES[k], false, "Wellness starts off");
  for (const k of SWITCH_KEYS) assert.equal(isSwitchKey(k), true);
  for (const bad of ["tour", "admin", "", null, 1, "athlete;drop", "client_tour "]) assert.equal(isSwitchKey(bad), false, String(bad));
  assert.equal(DEFAULT_SWITCHES.client_tour, false, "guides start off (phase 2)");
  assert.equal(DEFAULT_SWITCHES.coach_tour, false);
  for (const k of SWITCH_KEYS) assert.ok(SWITCH_INFO[k].label && SWITCH_INFO[k].on && SWITCH_INFO[k].off, `${k} is described on the admin page`);
});

test("drug messages point to the athlete page only while it exists", () => {
  assert.match(planDrugMessage(true), /หน้าสุขภาพนักกีฬา/);
  assert.doesNotMatch(planDrugMessage(false), /หน้าสุขภาพนักกีฬา/);
  assert.match(restrictedMessage(false), /ไม่บันทึกในระบบนี้/);
  assert.equal(planError("violates check constraint workouts_no_drugs", false), planDrugMessage(false));
  assert.equal(planError("other error", true), "other error");
});

test("phase 2–3 switches start off, stay off while locked, and follow onsite", () => {
  for (const k of ["onsite", "find", "gyms", "quests", "ads"] as const) assert.equal(DEFAULT_SWITCHES[k], false, k);
  const allOn = Object.fromEntries(SWITCH_KEYS.map((k) => [k, true])) as unknown as typeof DEFAULT_SWITCHES;
  const eff = effectiveSwitches(allOn);
  for (const k of SWITCH_KEYS) assert.equal(eff[k], !SWITCH_INFO[k].locked, `${k}: locked reads as off, the rest as set`);
  assert.equal(eff.athlete && eff.client_tour && eff.coach_tour, true, "switches that shipped are untouched");
  assert.deepEqual(SWITCH_KEYS.filter((k) => SWITCH_INFO[k].locked), [], "every phase 2–3 step is in (V2 waits for approved prices instead, actions/switches.ts)");
  assert.equal(effectiveSwitches({ ...allOn, onsite: false }).ads, false, "ads need onsite");
  assert.equal(effectiveSwitches({ ...allOn, onsite: false }).quests, false, "quests need onsite");
  for (const k of SWITCH_KEYS) for (const n of SWITCH_INFO[k].needs ?? []) assert.ok(SWITCH_KEYS.includes(n) && n !== k, `${k} needs ${n}`);
});
