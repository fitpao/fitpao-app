// The trainer home's "whose?" lists (README 6.43). npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickRows } from "./trainer-pick";

const people = [{ id: "a", name: "อนุชา", online: true }, { id: "b", name: "บุษบา", online: true }, { id: "c", name: "ชนิดา", online: false }];
const ctx = (over = {}) => ({ intake: new Map(), asks: new Set<string>(), date: (s: string) => s.slice(0, 10), ...over });

test("assessments: waiting ones first, with the day sent; the gym client opens their gym page", () => {
  const r = pickRows("intake", people, ctx({ intake: new Map([["b", { status: "submitted", at: "2026-11-16T09:00:00Z" }], ["a", { status: "approved", at: null }], ["c", { status: "clearance", at: null }]]) }));
  assert.deepEqual(r.map((x) => x.id), ["b", "c", "a"]);
  assert.equal(r[0].hint, "ส่งแล้ว รอคุณตรวจ · 2026-11-16");
  assert.equal(r[0].href, "/trainer/clients/b/intake");
  assert.equal(r[1].href, "/trainer/onsite/clients/c");
  assert.ok(r[0].urgent && r[1].urgent && !r[2].urgent);
});
test("meals: a client asking this trainer to plan comes first and opens the request", () => {
  const r = pickRows("meals", people, ctx({ asks: new Set(["c"]) }));
  assert.equal(r[0].id, "c");
  assert.equal(r[0].href, "/trainer/planner/c");
  assert.equal(r.find((x) => x.id === "a")!.href, "/trainer/clients/a#meals");
});
test("supplements and programs go to their pages", () => {
  assert.equal(pickRows("supps", people, ctx()).find((x) => x.id === "a")!.href, "/trainer/clients/a/supplements");
  assert.equal(pickRows("supps", people, ctx()).find((x) => x.id === "c")!.href, "/trainer/onsite/clients/c#meals");
  assert.ok(pickRows("program", people, ctx()).every((x) => x.href.endsWith("/programs/new")));
});
