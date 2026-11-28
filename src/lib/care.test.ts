// One home for online and onsite clients: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { clientTabs, livePack, planSide } from "./care";

test("the phone tab bar shows what the client uses (five slots at most, home and account always)", () => {
  const on = { onsite: true, find: true };
  assert.deepEqual(clientTabs({ online: true, gym: false, ...on }), ["/client", "/client/workouts", "/client/meals", "/client/chat", "/client/account"], "online only: as before");
  assert.deepEqual(clientTabs({ online: false, gym: true, ...on }), ["/client", "/client/meals", "/client/onsite", "/client/chat", "/client/account"], "onsite only: no workouts; chat with the trainer at the gym");
  assert.deepEqual(clientTabs({ online: true, gym: true, ...on }), ["/client", "/client/workouts", "/client/chat", "/client/onsite", "/client/account"], "both: meals sit on home");
  assert.deepEqual(clientTabs({ online: false, gym: false, ...on }), ["/client", "/client/meals", "/client/find", "/client/account"], "new client: find a trainer, nothing not bought");
  assert.deepEqual(clientTabs({ online: false, gym: true, onsite: false, find: false }), ["/client", "/client/meals", "/client/account"], "gym switched off: nothing from it");
  for (const online of [true, false]) for (const gym of [true, false]) for (const onsite of [true, false]) for (const find of [true, false]) {
    const t = clientTabs({ online, gym, onsite, find });
    assert.ok(t.length <= 5 && t[0] === "/client" && t.at(-1) === "/client/account" && new Set(t).size === t.length);
  }
});

test("a pack the client can still book from", () => {
  const k = { status: "paid", sessions: 10, refunded_sessions: 0, expires_on: "2026-12-31", used: 4 };
  assert.ok(livePack(k, "2026-11-14"));
  assert.ok(!livePack({ ...k, used: 10 }, "2026-11-14"), "all used");
  assert.ok(!livePack({ ...k, refunded_sessions: 6 }, "2026-11-14"), "the rest refunded");
  assert.ok(!livePack(k, "2027-01-01"), "expired");
  assert.ok(!livePack({ ...k, status: "pending" }, "2026-11-14"), "not paid");
});

test("the client sees which side a meal plan came from", () => {
  assert.equal(planSide("coach", "coach"), "online");
  assert.equal(planSide("gym-trainer", "coach"), "onsite");
  assert.equal(planSide("gym-trainer", null), "onsite");
});
