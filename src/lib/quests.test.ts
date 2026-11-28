// Gym check-in, XP, quests and boards (phase 3, step 5): npm run test:logic
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  XP, buddyDays, checkNickname, cleanRewardCode, countedVisits, gpsCheck, gymBoard, leaderboard, levelInfo, newRewardCode, noFacts,
  periodOf, questProgress, trainingDays, travelFlag, visitStatus, visitsOf, xpOf, type Facts, type Quest,
} from "./quests";
import { checkinToken, readCheckinToken, verifyCheckinToken } from "./checkin-token";
import { canReview, checkReply, checkReview, contactInText, reviewStats, shortName, starsLabel } from "./reviews";

const at = (day: string, hhmm: string) => `${day}T${hhmm}:00+07:00`;
const v = (id: string, gymId: string, day: string, method: "qr" | "gps", status: "ok" | "pending" | "flagged" | "void" = "ok", hhmm = "07:00") =>
  ({ id, gymId, day, at: at(day, hhmm), method, status });
const q = (over: Partial<Quest>): Pick<Quest, "id" | "metric" | "target" | "period" | "gym_id"> => ({ id: "q", metric: "checkin_days", target: 3, period: "month", gym_id: null, ...over });
const TODAY = "2026-11-13"; // a Friday

test("levels follow the XP total", () => {
  assert.equal(levelInfo(0).name, "มือใหม่");
  assert.deepEqual([levelInfo(99).level, levelInfo(100).level, levelInfo(1600).level], [1, 2, 6]);
  assert.equal(levelInfo(200).pct, 50, "halfway from 100 to 300");
  assert.equal(levelInfo(5000).next, null);
  assert.equal(levelInfo(5000).pct, 100);
});

test("a location check-in counts once the client trained that day; sessions at a gym count as visits", () => {
  const f: Facts = {
    visits: [v("a", "g1", "2026-11-10", "gps", "pending"), v("b", "g2", "2026-11-11", "gps", "pending"), v("c", "g3", "2026-11-12", "qr", "flagged")],
    sessions: [{ id: "s1", gymId: "g4", day: "2026-11-12", at: at("2026-11-12", "18:00"), status: "done" }, { id: "s2", gymId: null, day: "2026-11-09", at: at("2026-11-09", "18:00"), status: "done" }],
    workoutDays: ["2026-11-10"],
    claims: [],
  };
  const all = visitsOf(f);
  assert.equal(all.find((x) => x.id === "a")?.status, "ok", "workout logged the same day");
  assert.equal(all.find((x) => x.id === "b")?.status, "pending", "nothing logged that day yet");
  assert.ok(all.some((x) => x.id === "s-s1" && x.method === "session"), "a session at a gym is a visit there");
  assert.ok(!all.some((x) => x.id === "s-s2"), "…a session at the client's place isn't");
  assert.deepEqual(countedVisits(f).map((x) => x.id), ["a", "s-s1"], "held and pending ones don't count");
  assert.deepEqual([...trainingDays(f)].sort(), ["2026-11-09", "2026-11-10", "2026-11-12"]);
});

test("once per gym per day; a new gym earns a bonus", () => {
  const f: Facts = { ...noFacts(), visits: [v("a", "g1", "2026-11-02", "qr"), v("b", "g1", "2026-11-03", "qr"), v("c", "g2", "2026-11-03", "gps", "ok")] };
  f.sessions.push({ id: "s", gymId: "g1", day: "2026-11-03", at: at("2026-11-03", "09:00"), status: "done" });
  assert.equal(countedVisits(f).length, 3, "the session on a day already checked in at g1 doesn't count twice");
  const x = xpOf(f, TODAY);
  const visits = (XP.visit + XP.newGym) + XP.visit + (XP.visitGps + XP.newGymGps);
  assert.equal(x.total, visits + XP.session, `visits ${visits} + session ${XP.session}`);
  assert.equal(x.month, x.total);
});

test("a full week (3+ training days in a finished week) earns the streak bonus, workouts once per day", () => {
  const f: Facts = { ...noFacts(), workoutDays: ["2026-11-02", "2026-11-02", "2026-11-04", "2026-11-06"] };
  const x = xpOf(f, TODAY);
  assert.equal(x.total, XP.workout * 3 + XP.streak);
  assert.ok(x.events.some((e) => e.label.startsWith("ฝึกครบสัปดาห์") && e.day === "2026-11-08"));
  assert.equal(xpOf({ ...noFacts(), workoutDays: ["2026-11-10", "2026-11-11", "2026-11-12"] }, TODAY).total, XP.workout * 3, "this week isn't finished yet");
});

test("quest progress by metric", () => {
  const f: Facts = {
    visits: [v("old", "g1", "2026-10-20", "qr"), v("a", "g1", "2026-11-02", "qr"), v("b", "g2", "2026-11-05", "qr"), v("c", "g3", "2026-11-09", "gps", "ok"), v("d", "g1", "2026-11-10", "qr")],
    sessions: [
      { id: "s1", gymId: "g1", day: "2026-11-11", at: at("2026-11-11", "18:00"), status: "done" },
      { id: "s2", gymId: "g1", day: "2026-11-12", at: at("2026-11-12", "18:00"), status: "done" },
    ],
    workoutDays: ["2026-11-13"],
    claims: [],
  };
  const ctx = { today: TODAY, partnerGyms: ["g1", "g2", "g9"] };
  assert.equal(questProgress(f, q({ metric: "new_gyms", target: 3 }), ctx).value, 2, "g2 and g3 are new this month; g1 was visited in October");
  const partners = questProgress(f, q({ metric: "partner_gyms", target: 1, period: "once" }), ctx);
  assert.deepEqual([partners.value, partners.target, partners.done], [2, 3, false], "target = how many partner gyms there are");
  assert.equal(questProgress(f, q({ metric: "checkin_days", target: 12 }), ctx).value, 6);
  assert.equal(questProgress(f, q({ metric: "gym_visits", gym_id: "g1", target: 5 }), ctx).value, 4, "own check-ins + sessions at that gym this month");
  assert.equal(questProgress(f, q({ metric: "week_days", target: 5, period: "week" }), ctx).value, 5, "Mon 9th–Fri 13th: check-in, check-in, two sessions, a workout");
  assert.equal(questProgress(f, q({ metric: "train_days", target: 12 }), ctx).value, 8, "the last 28 days (from 16 Oct)");
  const nm = questProgress(f, q({ metric: "no_miss", target: 2 }), ctx);
  assert.equal(nm.done, true);
  f.sessions.push({ id: "s3", gymId: "g1", day: "2026-11-06", at: at("2026-11-06", "18:00"), status: "no_show_client" });
  const broken = questProgress(f, q({ metric: "no_miss", target: 2 }), ctx);
  assert.deepEqual([broken.done, broken.broken], [false, true], "missing a session this month breaks it");
  assert.equal(questProgress(f, q({ metric: "partner_gyms", target: 1 }), { today: TODAY, partnerGyms: [] }).done, false, "no partner gyms yet → can't finish");
});

test("claimed once per period", () => {
  assert.deepEqual([periodOf("month", TODAY), periodOf("week", TODAY), periodOf("once", TODAY)], ["2026-11", "2026-11-09", "once"]);
  const f: Facts = { ...noFacts(), visits: [v("a", "g1", "2026-11-02", "qr")], claims: [{ questId: "q", period: "2026-10", xp: 30, day: "2026-10-30" }] };
  const p = questProgress(f, q({ target: 1 }), { today: TODAY, partnerGyms: [] });
  assert.deepEqual([p.done, p.claimed], [true, false], "last month's claim doesn't block this month");
  f.claims.push({ questId: "q", period: "2026-11", xp: 30, day: TODAY });
  assert.equal(questProgress(f, q({ target: 1 }), { today: TODAY, partnerGyms: [] }).claimed, true);
});

test("buddies count when both checked in at the same gym within 90 minutes", () => {
  const me: Facts = { ...noFacts(), visits: [v("a", "g1", "2026-11-03", "qr", "ok", "07:00"), v("b", "g1", "2026-11-05", "qr", "ok", "07:00"), v("c", "g2", "2026-11-07", "qr")] };
  const buddy: Facts = { ...noFacts(), visits: [v("x", "g1", "2026-11-03", "qr", "ok", "08:20"), v("y", "g1", "2026-11-05", "qr", "ok", "09:00"), v("z", "g1", "2026-11-07", "qr")] };
  assert.deepEqual(buddyDays(me, [buddy], "2026-11"), ["2026-11-03"], "the 5th is 2 hours apart; the 7th different gyms");
  assert.equal(questProgress(me, q({ metric: "buddy", target: 2 }), { today: TODAY, partnerGyms: [], buddies: [buddy] }).value, 1);
});

test("check-ins: impossible travel is held, a location needs the gym's radius and an accurate phone", () => {
  const a = { name: "ฟิตฮับ อารีย์", lat: 13.7797, lng: 100.5446 }, b = { name: "มูฟคลับ พระราม 9", lat: 13.7579, lng: 100.5658 };
  const t0 = Date.parse(at(TODAY, "10:00"));
  assert.match(travelFlag({ gym: a, at: t0 }, { gym: b, at: t0 + 60_000 }) ?? "", /ฟิตฮับ อารีย์ → มูฟคลับ พระราม 9 3\.\d กม\. ใน 1 นาที/);
  assert.equal(travelFlag({ gym: a, at: t0 }, { gym: b, at: t0 + 30 * 60_000 }), null, "3 km in half an hour is fine");
  assert.equal(visitStatus({ method: "gps", flag: null, trainedToday: false }), "pending");
  assert.equal(visitStatus({ method: "gps", flag: null, trainedToday: true }), "ok");
  assert.equal(visitStatus({ method: "qr", flag: null, trainedToday: false }), "ok");
  assert.equal(visitStatus({ method: "qr", flag: "x", trainedToday: true }), "flagged");
  assert.deepEqual(gpsCheck({ lat: 13.7798, lng: 100.5447, accuracy: 20 }, a), { ok: true, distance: 16 });
  assert.equal(gpsCheck({ lat: 13.7830, lng: 100.5446, accuracy: 20 }, a).ok, false, "about 370 m away");
  assert.match(gpsCheck({ lat: 13.7797, lng: 100.5446, accuracy: 900 }, a).ok ? "" : gpsCheck({ lat: 13.7797, lng: 100.5446, accuracy: 900 }, a).error!, /ไม่แม่น/);
});

test("reward and friend codes", () => {
  let i = 0;
  const code = newRewardCode(() => i++ % 32);
  assert.match(code, /^[2-9A-HJ-NP-Z]{6}$/);
  assert.equal(cleanRewardCode(" nt7k-2q "), "NT7K2Q");
  assert.equal(cleanRewardCode("https://app.example/r=NT7K2Q"), "NT7K2Q");
  assert.equal(cleanRewardCode("ABCD2345"), null, "8 characters is a gym pass, not a reward");
  assert.equal(cleanRewardCode("NT7K2O"), null, "no O (looks like 0)");
  assert.equal(checkNickname("ชายสายเหล็ก"), null);
  assert.ok(checkNickname("a"));
  assert.ok(checkNickname("โทร 0812345678"));
});

test("boards: opted-in nicknames, monthly XP; a gym's board shows earlier days only", () => {
  const facts = new Map<string, Facts>([
    ["c1", { ...noFacts(), visits: [v("a", "g1", "2026-11-02", "qr"), v("b", "g2", "2026-11-03", "qr")] }],
    ["c2", { ...noFacts(), visits: [v("c", "g1", "2026-11-02", "qr")] }],
    ["c3", noFacts()],
  ]);
  const b = leaderboard([{ clientId: "c1", nickname: "ชาย" }, { clientId: "c2", nickname: "นัท" }, { clientId: "c3", nickname: "เงียบ" }], facts, TODAY);
  assert.deepEqual(b.map((r) => r.nickname), ["ชาย", "นัท"], "no XP this month → not listed");
  const visits = [{ clientId: "c1", day: "2026-11-12" }, { clientId: "c2", day: "2026-11-12" }, { clientId: "c1", day: "2026-11-10" }, { clientId: "c4", day: TODAY }];
  const g = gymBoard(visits, new Map([["c1", "ชาย"]]), TODAY);
  assert.deepEqual([g.yesterday, g.week], [2, 3], "today's check-ins are not shown");
  assert.deepEqual(g.regulars, [{ nickname: "ชาย", n: 2 }], "only people who joined the board, by nickname");
});

test("the counter QR is signed per gym and expires in minutes", () => {
  const gym = "3f0c6a2e-8a1b-4c5d-9e7f-0a1b2c3d4e5f", secret = "a".repeat(64);
  const now = Date.parse(at(TODAY, "10:00"));
  const tok = checkinToken(gym, secret, now);
  const t = readCheckinToken(tok)!;
  assert.equal(t.gymId, gym);
  assert.equal(verifyCheckinToken(t, secret, now + 60_000), "ok");
  assert.equal(verifyCheckinToken(t, secret, now + 4 * 60_000), "expired", "a photo sent to a friend stops working");
  assert.equal(verifyCheckinToken(t, "b".repeat(64), now), "bad", "another gym's secret");
  assert.equal(verifyCheckinToken({ ...t, gymId: "3f0c6a2e-8a1b-4c5d-9e7f-0a1b2c3d4e50" }, secret, now), "bad", "swapping the gym breaks the signature");
  assert.equal(readCheckinToken("not-a-token"), null);
  assert.equal(readCheckinToken(`${tok}.x`), null);
});

test("reviews: stats, names, what may be written, who may write", () => {
  assert.deepEqual(reviewStats([5, 4, 4, 3, 9]), { avg: 4, count: 4, dist: [0, 0, 1, 2, 1] }, "a bad value is ignored");
  assert.equal(reviewStats([5, 4]).avg, 4.5);
  assert.equal(reviewStats([]).avg, 0);
  assert.match(starsLabel({ avg: 4.67, count: 12 }), /^4\.7 จาก 5 ดาว จาก 12 รีวิว$/);
  assert.match(starsLabel({ avg: 5, count: 1 }), /ยังน้อย/);
  assert.equal(shortName("สมชาย ใจดี"), "สมชาย ใ.");
  assert.equal(shortName("Nat"), "Nat");
  assert.equal(shortName("  "), "ลูกค้า");
  assert.equal(checkReview({ rating: 5, body: "ดีมาก" }), null);
  assert.ok(checkReview({ rating: 0, body: "" }));
  assert.ok(checkReview({ rating: 4.5, body: "" }));
  assert.ok(checkReview({ rating: 5, body: "x".repeat(501) }));
  assert.ok(contactInText("โทร 081-234-5678"));
  assert.ok(contactInText("ไลน์ @coachmax"));
  assert.ok(!contactInText("เทรน 3 ครั้ง ลดไป 2 กิโล"));
  assert.ok(checkReview({ rating: 5, body: "ติดต่อ 0812345678" }));
  assert.equal(checkReply("ขอบคุณครับ"), null);
  assert.ok(checkReply("   "));
  const now = Date.parse("2026-11-13T00:00:00Z");
  assert.equal(canReview({ doneSessions: 1, onlinePaidAt: [] }, now), true);
  assert.equal(canReview({ doneSessions: 0, onlinePaidAt: ["2026-11-10T00:00:00Z"] }, now), false, "paid 3 days ago: not yet");
  assert.equal(canReview({ doneSessions: 0, onlinePaidAt: ["2026-11-01T00:00:00Z"] }, now), true);
});
