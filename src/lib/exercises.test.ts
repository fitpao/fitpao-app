// The shared exercise library: npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import { builtinLib, canonical, checkExerciseName, exKey, libFromRows, matchExercise, similarExercises } from "./exercises";

test("names match ignoring case, spaces and punctuation (same rule as exercise_key() in the database)", () => {
  assert.equal(exKey("Lat Pull-Down"), "latpulldown");
  assert.equal(exKey("Farmer's Carry"), exKey("farmers  carry"));
  assert.equal(exKey("สควอท ค้าง (Wall Sit)"), "สควอทค้างwallsit");
  const lib = builtinLib();
  assert.equal(matchExercise(lib, "lat pull-down"), "Lat Pulldown");
  assert.equal(canonical(lib, "  goblet   SQUAT "), "Goblet Squat");
  assert.equal(canonical(lib, "  Landmine   Press "), "Landmine Press", "a new name is only tidied");
});

test("trainers' additions join the list; a merged name leads to the kept one; hidden ones aren't offered", () => {
  const lib = libFromRows([
    { name: "Sled Push", key: "sledpush", status: "ok" },
    { name: "Hip Abduction Machine", key: "hipabductionmachine", status: "new" },
    { name: "Hip Abductor", key: "hipabductor", status: "hidden", target: "Hip Abduction Machine" },
    { name: "ดูไลน์", key: "ดูไลน์", status: "hidden" },
    { name: "Back Squat", key: "backsquat", status: "builtin" },
  ]);
  assert.ok(lib.names.includes("Sled Push") && lib.names.includes("Hip Abduction Machine"));
  assert.equal(lib.names.filter((n) => n === "Back Squat").length, 1, "built-ins aren't listed twice");
  assert.ok(!lib.names.includes("Hip Abductor") && !lib.names.includes("ดูไลน์"));
  assert.equal(matchExercise(lib, "hip abductor"), "Hip Abduction Machine");
  assert.equal(lib.names.indexOf("Back Squat"), 0, "built-in order first");
});

test("names others will see stay clean", () => {
  assert.equal(checkExerciseName("ท่าสควอทค้างไว้ (Wall Sit)"), null);
  assert.equal(checkExerciseName("Push-up 45°"), "ชื่อท่าใช้ได้เฉพาะตัวอักษรไทย อังกฤษ ตัวเลข และ - ( ) / &");
  assert.match(checkExerciseName("ทักไลน์ @coach")!, /ลิงก์/);
  assert.match(checkExerciseName("โทร 0812345678")!, /เบอร์/);
  assert.match(checkExerciseName("ก")!, /สั้น/);
});

test("did you mean …?", () => {
  const lib = builtinLib();
  assert.ok(similarExercises(lib, "Hip Thust").includes("Hip Thrust"));
  assert.ok(similarExercises(lib, "Bulgarian Split Squats").includes("Bulgarian Split Squat"));
  assert.deepEqual(similarExercises(lib, "ab"), [], "too short to guess");
});
