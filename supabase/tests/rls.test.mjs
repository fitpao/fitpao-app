import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";

// ทดสอบ migration + RLS กับ Postgres จริงในเครื่อง (ไม่ต้องมี Supabase project)
// ติดตั้ง: npm i -D embedded-postgres pg   แล้วรัน: npm run test:db
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, "..");
const dir = path.join(here, ".pgdata");
fs.rmSync(dir, { recursive: true, force: true });

const pgServer = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "pw", port: 54399, persistent: false, createPostgresUser: process.getuid?.() === 0, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
await pgServer.initialise();
await pgServer.start();
await pgServer.createDatabase("app");
const db = new pg.Client({ host: "localhost", port: 54399, user: "postgres", password: "pw", database: "app" });
await db.connect();

let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failures++; };

async function asUser(uid, fn) {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const r = await fn();
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
/** the server with the secret key (bypasses RLS, may call admin_* functions) */
async function asService(fn) {
  await db.query("begin");
  try {
    await db.query("set local role service_role");
    const r = await fn();
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
async function expectError(label, fn) {
  try { await fn(); ok(false, label + " (expected error, got success)"); }
  catch (e) { ok(true, `${label} → ${e.message.split("\n")[0]}`); }
}

try {
  await db.query(fs.readFileSync(path.join(here, "supabase-stub.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261105000000_init.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261106000000_retention_money.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261107000000_intake.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261108000000_supps_athlete_monitor.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261109000000_athlete_upgrade.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261110000000_admin.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261111000000_approval_terms_hardening.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261112000000_launch_pdpa.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261113000000_signup_consents.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261114000000_feature_switches.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261114000000_feature_switches.sql"), "utf8")); // safe to run twice
  await db.query(fs.readFileSync(path.join(root, "seed.sql"), "utf8"));
  ok(true, "migration + seed applied");

  const mk = async (email, meta) => (await db.query("insert into auth.users (email, raw_user_meta_data) values ($1,$2) returning id", [email, meta])).rows[0].id;
  const T = await mk("coach@x.com", { role: "trainer", full_name: "Coach Max" });
  const T2 = await mk("coach2@x.com", { role: "trainer", full_name: "Coach B" });
  ok((await db.query("select count(*)::int n from profiles where id = any($1) and approved_at is null", [[T, T2]])).rows[0].n === 2, "new trainers wait for approval");
  await db.query("update profiles set approved_at = now() where id = any($1)", [[T, T2]]); // the admin approves them
  const code = (await db.query("select invite_code from profiles where id=$1", [T])).rows[0].invite_code;
  const code2 = (await db.query("select invite_code from profiles where id=$1", [T2])).rows[0].invite_code;
  ok(/^[A-Z2-9]{6}$/.test(code), `trainer invite code generated (${code})`);
  const C1 = await mk("c1@x.com", { role: "client", full_name: "Client One", invite_code: code.toLowerCase() });
  const C2 = await mk("c2@x.com", { full_name: "Client Two" });
  const rel = (await db.query("select id from coaching_relationships where trainer_id=$1 and client_id=$2", [T, C1])).rows[0]?.id;
  ok(!!rel, "client linked to trainer via invite code at signup");
  ok((await db.query("select role from profiles where id=$1", [C2])).rows[0].role === "client", "missing role defaults to client");

  // join_trainer
  await asUser(C2, () => db.query("select join_trainer($1)", [code2]));
  ok((await db.query("select count(*)::int n from coaching_relationships where client_id=$1 and status='active'", [C2])).rows[0].n === 1, "C2 joins T2 by code");
  await expectError("client cannot join a second trainer", () => asUser(C2, () => db.query("select join_trainer($1)", [code])));
  await expectError("trainer cannot call join_trainer", () => asUser(T2, () => db.query("select join_trainer($1)", [code])));

  // profiles
  await expectError("client cannot change own role", () => asUser(C1, () => db.query("update profiles set role='trainer' where id=$1", [C1])));
  const visible = await asUser(T, () => db.query("select id from profiles"));
  ok(visible.rows.length === 2, `trainer sees self + own client only (${visible.rows.length})`);
  const c1sees = await asUser(C1, () => db.query("select id from profiles"));
  ok(c1sees.rows.length === 2, `client sees self + trainer (${c1sees.rows.length})`);

  // programs
  const payload = {
    client_id: C1, title: "Hypertrophy W1", period: "weekly", start_date: "2026-11-09", end_date: "2026-11-15",
    days: [
      { date: "2026-11-09", title: "Push", exercises: [
        { name: "Bench Press", sets: 4, reps: "6-8", weight_kg: 80, rest_seconds: 120 },
        { name: "Incline DB Press", sets: 3, reps: "10", weight_kg: "", notes: "ช้าลงตอนลง" } ] },
      { date: "2026-11-10", title: "Rest", is_rest_day: true, exercises: [] },
    ],
  };
  const pid = (await asUser(T, () => db.query("select create_program($1) id", [payload]))).rows[0].id;
  ok(!!pid, "trainer creates weekly program via RPC");
  await expectError("trainer cannot create program for someone else's client", () =>
    asUser(T, () => db.query("select create_program($1)", [{ ...payload, client_id: C2 }])));
  await expectError("client cannot create program", () => asUser(C1, () => db.query("select create_program($1)", [payload])));

  const wo = await asUser(C1, () => db.query("select w.id, w.title, (select count(*)::int from workout_exercises e where e.workout_id=w.id) n from workouts w order by position"));
  ok(wo.rows.length === 2 && wo.rows[0].n === 2, "client reads own workouts + exercises");
  ok((await asUser(C2, () => db.query("select * from workouts"))).rows.length === 0, "other client sees no workouts");
  const exId = (await asUser(C1, () => db.query("select id from workout_exercises order by position limit 1"))).rows[0].id;

  await asUser(C1, () => db.query(
    "insert into set_logs (workout_exercise_id, client_id, set_number, reps, weight_kg) values ($1,$2,1,8,80),($1,$2,2,7,80) on conflict (workout_exercise_id,set_number) do update set reps=excluded.reps", [exId, C1]));
  ok(true, "client logs sets on own exercise");
  await expectError("other client cannot log on C1 exercise", () =>
    asUser(C2, () => db.query("insert into set_logs (workout_exercise_id, client_id, set_number, reps) values ($1,$2,1,5)", [exId, C2])));
  await asUser(C1, () => db.query("insert into workout_checkins (workout_id, client_id, rating, client_note) values ($1,$2,4,'ดีมาก')", [wo.rows[0].id, C1]));
  ok((await asUser(T, () => db.query("select * from workout_checkins"))).rows.length === 1, "trainer reads client check-in");
  ok((await asUser(T2, () => db.query("select * from set_logs"))).rows.length === 0, "other trainer reads no set logs");

  // meal plan
  const mp = { client_id: C1, title: "Cut 2100", period: "daily", start_date: "2026-11-09", end_date: "2026-11-09",
    target_calories: 2100, target_protein_g: 180, target_carbs_g: 200, target_fat_g: 65,
    days: [{ date: "2026-11-09", meals: [{ slot: "breakfast", name: "ข้าวต้มอกไก่", calories: 450, protein_g: 40, carbs_g: 55, fat_g: 8 }] }] };
  ok(!!(await asUser(T, () => db.query("select create_meal_plan($1) id", [mp]))).rows[0].id, "trainer creates meal plan via RPC");
  const meal = (await asUser(C1, () => db.query("select id from meals"))).rows[0];
  ok(!!meal, "client reads meals");
  const ml = (await asUser(C1, () => db.query("insert into meal_logs (client_id, meal_id, log_date, photo_path) values ($1,$2,'2026-11-09',$3) returning id", [C1, meal.id, `${C1}/a.jpg`]))).rows[0].id;
  await expectError("client cannot write trainer_feedback... (row not updatable by client)", async () => {
    const r = await asUser(C1, () => db.query("update meal_logs set trainer_feedback='self' where id=$1", [ml]));
    if (r.rowCount === 0) throw new Error("0 rows updated (RLS)");
  });
  await expectError("client cannot change meal_logs.photo_path (column grant)", () =>
    asUser(C1, () => db.query("update meal_logs set photo_path='x' where id=$1", [ml])));
  const fb = await asUser(T, () => db.query("update meal_logs set trainer_feedback='โปรตีนดี', feedback_at=now() where id=$1", [ml]));
  ok(fb.rowCount === 1, "trainer leaves meal feedback");

  // form check
  const fc = (await asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Squat',$2) returning id", [C1, `${C1}/s.mp4`]))).rows[0].id;
  await asUser(T, () => db.query("insert into form_check_comments (form_check_id, author_id, body, video_time_seconds) values ($1,$2,'เข่าบิดเข้าที่วินาทีนี้',3.5)", [fc, T]));
  const rev = await asUser(T, () => db.query("update form_checks set status='reviewed', score=7, summary='ดีขึ้น', reviewed_at=now() where id=$1", [fc]));
  ok(rev.rowCount === 1, "trainer scores form check");
  const self = await asUser(C1, () => db.query("update form_checks set score=10 where id=$1", [fc]));
  ok(self.rowCount === 0, "client cannot score own form check");
  ok((await asUser(C1, () => db.query("select * from form_check_comments where form_check_id=$1", [fc]))).rows.length === 1, "client reads trainer comment");
  ok((await asUser(T2, () => db.query("select * from form_checks"))).rows.length === 0, "other trainer sees no form checks");

  // chat
  await asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'สวัสดีโค้ช')", [rel, C1]));
  await expectError("outsider cannot post into thread", () =>
    asUser(C2, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'hi')", [rel, C2])));
  ok((await asUser(C2, () => db.query("select * from messages"))).rows.length === 0, "outsider reads no messages");
  const mr = await asUser(T, () => db.query("update messages set read_at=now() where relationship_id=$1 and sender_id<>$2 and read_at is null", [rel, T]));
  ok(mr.rowCount === 1, "recipient marks message read");
  await expectError("cannot edit message body", () => asUser(T, () => db.query("update messages set body='x' where relationship_id=$1", [rel])));

  // storage
  await asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('form-videos', $1)", [`${C1}/s.mp4`]));
  ok(true, "client uploads video into own folder");
  await expectError("client cannot upload into another folder", () =>
    asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('form-videos', $1)", [`${C2}/x.mp4`])));
  ok((await asUser(T, () => db.query("select * from storage.objects where bucket_id='form-videos'"))).rows.length === 1, "trainer can read client video");
  ok((await asUser(T2, () => db.query("select * from storage.objects"))).rows.length === 0, "other trainer cannot read video");
  await asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('chat-images', $1)", [`${rel}/p.jpg`]));
  ok((await asUser(C1, () => db.query("select * from storage.objects where bucket_id='chat-images'"))).rows.length === 1, "chat image visible to thread member");
  await expectError("garbage folder name does not crash policy", async () => {
    await asUser(C2, () => db.query("insert into storage.objects (bucket_id, name) values ('chat-images', 'not-a-uuid/p.jpg')"));
  });

  // billing
  ok((await asUser(C1, () => db.query("select * from packages"))).rows.length === 6, "client reads 6 packages (3 standard + 3 athlete)");
  await expectError("client cannot create subscription directly", () =>
    asUser(C1, () => db.query("insert into subscriptions (client_id, package_id) select $1, id from packages limit 1", [C1])));

  // ================= phase A: body logs, reports, renewals, trainer money =================
  // body logs
  await asUser(C1, () => db.query("insert into body_logs (client_id, log_date, weight_kg, waist_cm) values ($1, current_date - 30, 74.2, 81), ($1, current_date - 2, 75.4, 80.5)", [C1]));
  ok(true, "client records own body metrics");
  await expectError("client cannot record for another client", () => asUser(C1, () => db.query("insert into body_logs (client_id, log_date, weight_kg) values ($1, current_date, 70)", [C2])));
  await expectError("future date rejected", () => asUser(C1, () => db.query("insert into body_logs (client_id, log_date, weight_kg) values ($1, current_date + 10, 70)", [C1])));
  await expectError("impossible weight rejected", () => asUser(C1, () => db.query("insert into body_logs (client_id, log_date, weight_kg) values ($1, current_date, 500)", [C1])));
  ok((await asUser(T, () => db.query("select * from body_logs"))).rows.length === 2, "coach reads client's body logs");
  ok((await asUser(T2, () => db.query("select * from body_logs"))).rows.length === 0, "other coach reads none");

  // monthly reports
  await expectError("coach cannot write a report straight to the API (the server computes the numbers)", () => asUser(T, () => db.query(
    "insert into progress_reports (trainer_id, client_id, period_start, period_end, month_no, stats, note) values ($1,$2,current_date,current_date,1,'{\"done\":999}','x')", [T, C1])));
  const rep = (await asService(() => db.query(
    "insert into progress_reports (trainer_id, client_id, period_start, period_end, month_no, stats, note, next_goals, renew_invite) values ($1,$2,current_date-29,current_date,2,$3,'ฝึกครบ 90%','{\"Squat 105 kg\"}',true) returning id",
    [T, C1, { planned: 10, done: 9 }]))).rows[0].id;
  ok(!!rep, "coach sends report to own client");
  await expectError("coach cannot send report to another coach's client", () => asUser(T2, () => db.query(
    "insert into progress_reports (trainer_id, client_id, period_start, period_end, month_no, note) values ($1,$2,current_date,current_date,1,'x')", [T2, C1])));
  await expectError("client cannot write own report", () => asUser(C1, () => db.query(
    "insert into progress_reports (trainer_id, client_id, period_start, period_end, month_no, note) values ($1,$2,current_date,current_date,1,'x')", [T, C1])));
  await expectError("empty report rejected", () => asService(() => db.query(
    "insert into progress_reports (trainer_id, client_id, period_start, period_end, month_no) values ($1,$2,current_date,current_date,1)", [T, C1])));
  ok((await asUser(C1, () => db.query("select * from progress_reports"))).rows.length === 1, "client reads own report");
  ok((await asUser(C2, () => db.query("select * from progress_reports"))).rows.length === 0, "other client reads none");
  ok((await asUser(C1, () => db.query("update progress_reports set read_at=now() where id=$1", [rep]))).rowCount === 1, "client marks report read");
  await expectError("client cannot edit coach's note", () => asUser(C1, () => db.query("update progress_reports set note='hacked' where id=$1", [rep])));

  // chat attachments
  await asUser(T, () => db.query("insert into messages (relationship_id, sender_id, body, report_id, renew_invite) values ($1,$2,'สรุปเดือนนี้',$3,true)", [rel, T, rep]));
  ok(true, "coach posts report card + renew button");
  await expectError("client cannot post a renew button", () => asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, body, renew_invite) values ($1,$2,'x',true)", [rel, C1])));
  await expectError("client cannot attach a report", () => asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, body, report_id) values ($1,$2,'x',$3)", [rel, C1, rep])));
  const rel2 = (await db.query("select id from coaching_relationships where client_id=$1", [C2])).rows[0].id;
  await expectError("coach cannot attach C1's report in another thread", () => asUser(T2, () => db.query("insert into messages (relationship_id, sender_id, body, report_id) values ($1,$2,'x',$3)", [rel2, T2, rep])));

  // renewal nudge
  const pk = (await db.query("select id from packages order by sort_order limit 1")).rows[0].id;
  const sub1 = (await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '20 days', now() + interval '10 days') returning id", [C1, pk])).rows[0].id;
  ok(!!(await asUser(T, () => db.query("select nudge_renewal($1) t", [C1]))).rows[0].t, "coach invites own client to renew");
  await expectError("second nudge within 20 h refused", () => asUser(T, () => db.query("select nudge_renewal($1)", [C1])));
  await expectError("other coach cannot nudge", () => asUser(T2, () => db.query("select nudge_renewal($1)", [C1])));
  await expectError("client cannot nudge", () => asUser(C1, () => db.query("select nudge_renewal($1)", [C1])));
  await expectError("client cannot set renewal_nudged_at directly", () => asUser(C1, () => db.query("update subscriptions set renewal_nudged_at=null where id=$1", [sub1])));

  // trainer earnings: one cleared payment (฿2,900, 17% fee, 5-day hold) and one still on hold
  await db.query(`insert into payments (subscription_id, client_id, amount_satang, provider, status, paid_at, raw_event, trainer_id, fee_pct, hold_days) values
    ($1,$2,290000,'mock','succeeded', now() - interval '10 days', '{"card":"secret"}', $3, 17, 5),
    ($1,$2,290000,'mock','succeeded', now() - interval '1 day', '{}', $3, 17, 5)`, [sub1, C1, T]);
  ok((await asUser(T, () => db.query("select id, amount_satang from payments"))).rows.length === 2, "coach reads own earnings rows");
  const earn = (await asUser(T, () => db.query("select * from my_earnings()"))).rows;
  ok(earn.length === 2 && Number(earn[0].fee_pct) === 17 && earn[0].client_name === "Client One", "coach reads own fee through my_earnings()");
  await expectError("client cannot see the coach's fee on their payment", () => asUser(C1, () => db.query("select fee_pct from payments")));
  ok((await asUser(C1, () => db.query("select * from my_earnings()"))).rows.length === 0, "my_earnings() is empty for a client");
  ok((await asUser(T2, () => db.query("select id from payments"))).rows.length === 0, "other coach reads none");
  await expectError("raw gateway payload hidden from coach", () => asUser(T, () => db.query("select raw_event from payments")));
  await expectError("raw gateway payload hidden from client", () => asUser(C1, () => db.query("select raw_event from payments")));
  ok((await asUser(C1, () => db.query("select id, status, amount_satang from payments"))).rows.length === 2, "client still reads own payments (safe columns)");
  const bal = (await asUser(T, () => db.query("select * from my_balance()"))).rows[0];
  ok(Number(bal.available) === 240700 && Number(bal.pending) === 240700, `balance: ฿${bal.available / 100} available, ฿${bal.pending / 100} on hold`);
  await expectError("coach cannot read another coach's balance", () => asUser(T2, () => db.query("select * from trainer_balance($1)", [T])));

  // payouts
  await expectError("no bank account → no payout", () => asUser(T, () => db.query("select request_payout(100000)")));
  await expectError("coach cannot write bank account directly", () => asUser(T, () => db.query("insert into trainer_bank_accounts (trainer_id, bank_code, account_last4, holder_name) values ($1,'kbank','1234','Coach Max')", [T])));
  await db.query("insert into trainer_bank_accounts (trainer_id, bank_code, account_last4, holder_name, provider_recipient_id) values ($1,'kbank','4821','Coach Max','recp_secret')", [T]);
  ok((await asUser(T, () => db.query("select bank_code, account_last4 from trainer_bank_accounts"))).rows.length === 1, "coach reads own bank (last 4 only)");
  await expectError("provider recipient id hidden", () => asUser(T, () => db.query("select provider_recipient_id from trainer_bank_accounts")));
  ok((await asUser(T2, () => db.query("select bank_code from trainer_bank_accounts"))).rows.length === 0, "other coach sees no bank");
  await expectError("below ฿300 refused", () => asUser(T, () => db.query("select request_payout(20000)")));
  await expectError("more than available refused", () => asUser(T, () => db.query("select request_payout(300000)")));
  ok(!!(await asUser(T, () => db.query("select request_payout(100000) id"))).rows[0].id, "coach withdraws ฿1,000");
  ok(Number((await asUser(T, () => db.query("select available from my_balance()"))).rows[0].available) === 140700, "balance drops while transfer is processing");
  await expectError("cannot withdraw the same money twice", () => asUser(T, () => db.query("select request_payout(150000)")));
  await expectError("client cannot request payout", () => asUser(C1, () => db.query("select request_payout(30000)")));
  await expectError("coach cannot insert payout directly", () => asUser(T, () => db.query("insert into payouts (trainer_id, amount_satang, bank_code, account_last4) values ($1, 30000, 'kbank', '4821')", [T])));
  await expectError("coach cannot mark payout paid", () => asUser(T, () => db.query("update payouts set status='paid'")));

  // body photos
  await asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('body-photos', $1)", [`${C1}/inbody.jpg`]));
  ok((await asUser(T, () => db.query("select * from storage.objects where bucket_id='body-photos'"))).rows.length === 1, "coach reads client's BIA photo");
  ok((await asUser(T2, () => db.query("select * from storage.objects where bucket_id='body-photos'"))).rows.length === 0, "other coach cannot");

  // ================= phase B1: health screening + goals =================
  const health = "parq, condition_tags, conditions, medications, pregnant, injuries, emergency_name, emergency_phone, consent_at, health_done_at";
  await asUser(C1, () => db.query(`insert into client_intakes (client_id, ${health}) values ($1, '{f,f,f,f,f,f,f}', '{}', '', '', false, '[]', 'แม่', '081-234-5678', now(), now())`, [C1]));
  ok(true, "client saves own health screening");
  await expectError("client cannot write another client's intake", () => asUser(C1, () => db.query("insert into client_intakes (client_id) values ($1)", [C2])));
  await expectError("a trainer account has no intake", () => asUser(T, () => db.query("insert into client_intakes (client_id) values ($1)", [T])));
  await expectError("client cannot set screening level", () => asUser(C1, () => db.query("update client_intakes set screening_level='clear' where client_id=$1", [C1])));
  await expectError("client cannot approve themselves", () => asUser(C1, () => db.query("update client_intakes set status='approved' where client_id=$1", [C1])));
  await asUser(C1, () => db.query("update client_intakes set parq='{f,t,f,f,f,f,f}' where client_id=$1", [C1]));
  ok((await db.query("select screening_level from client_intakes where client_id=$1", [C1])).rows[0].screening_level === "clearance", "chest pain answer → database flags medical clearance");
  await expectError("submit refused until body + goals are filled", () => asUser(C1, () => db.query("select submit_intake()")));
  await asUser(C1, () => db.query(`update client_intakes set sex='male', age=34, height_cm=175, weight_kg=78, activity='light', goal='fat_loss', experience='beginner',
    days_per_week=3, session_min=60, equipment='gym', diet='omni', allergies='{shellfish}', meals_per_day=4 where client_id=$1`, [C1]));
  ok((await asUser(C1, () => db.query("select submit_intake() s"))).rows[0].s === "clearance", "submitted intake is held for clearance");
  await expectError("bad allergy code rejected", () => asUser(C1, () => db.query("update client_intakes set allergies='{cats}' where client_id=$1", [C1])));
  await expectError("medical file outside own folder rejected", () => asUser(C1, () => db.query(`update client_intakes set medical_files=$2 where client_id=$1`, [C1, JSON.stringify([{ path: `${C2}/x.pdf`, name: "x.pdf" }])])));
  await asUser(C1, () => db.query("update client_intakes set parq='{f,f,f,f,f,f,f}' where client_id=$1", [C1]));
  ok((await db.query("select screening_level from client_intakes where client_id=$1", [C1])).rows[0].screening_level === "clearance", "hold stays after answers are flipped to no");
  await asUser(C1, () => db.query(`insert into client_intakes (client_id, dislikes) values ($1, 'เห็ด')
    on conflict (client_id) do update set client_id = excluded.client_id, dislikes = excluded.dislikes`, [C1]));
  ok(true, "app-style upsert works for the client");
  await expectError("upsert cannot move the row to another client", () => asUser(C1, () => db.query(`insert into client_intakes (client_id, dislikes) values ($1, 'x')
    on conflict (client_id) do update set client_id = $2`, [C1, C2])));
  ok((await asUser(T, () => db.query("select client_id from client_intakes"))).rows.length === 1, "coach reads own client's intake");
  ok((await asUser(T2, () => db.query("select client_id from client_intakes"))).rows.length === 0, "other coach reads none");
  ok((await asUser(C2, () => db.query("select client_id from client_intakes"))).rows.length === 0, "other client reads none");
  ok((await asUser(T, () => db.query("update client_intakes set parq='{f,f,f,f,f,f,f}' where client_id=$1", [C1]))).rowCount === 0, "coach cannot edit the answers");
  await expectError("approve refused without clearance", () => asUser(T, () => db.query("select approve_intake($1)", [C1])));
  await expectError("other coach cannot approve", () => asUser(T2, () => db.query("select approve_intake($1, true)", [C1])));
  await expectError("client cannot approve", () => asUser(C1, () => db.query("select approve_intake($1, true)", [C1])));
  ok((await asUser(T, () => db.query("select approve_intake($1, true) s", [C1]))).rows[0].s === "approved", "coach approves after confirming clearance");
  await asUser(C1, () => db.query("update client_intakes set parq='{t,f,f,f,f,f,f}' where client_id=$1", [C1]));
  const back = (await db.query("select status, clearance_received_at from client_intakes where client_id=$1", [C1])).rows[0];
  ok(back.status === "clearance" && back.clearance_received_at === null, "new heart answer after approval puts it back on hold");
  await asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('medical-docs', $1)", [`${C1}/doctor.pdf`]));
  ok((await asUser(T, () => db.query("select * from storage.objects where bucket_id='medical-docs'"))).rows.length === 1, "coach reads client's medical document");
  ok((await asUser(T2, () => db.query("select * from storage.objects where bucket_id='medical-docs'"))).rows.length === 0, "other coach cannot");

  // ================= phase B2: supplements =================
  const addSupp = (who, client, name, dose, note = null, since = "th_today() - 20") =>
    asUser(who, () => db.query(`insert into supplements (trainer_id, client_id, name, dose, timing, days, note, since) values ($1,$2,$3,$4,'meal','daily',$5, ${since}) returning id`, [who, client, name, dose, note]));
  const sCreatine = (await addSupp(T, C1, "Creatine Monohydrate", "5 g")).rows[0].id;
  ok(!!sCreatine, "coach recommends a supplement to own client");
  await addSupp(T, C1, "Collagen peptide", "10 g");
  ok(true, "collagen peptide is not mistaken for a drug");
  await expectError("coach cannot put testosterone in the supplement list", () => addSupp(T, C1, "Testosterone Enanthate", "250 mg"));
  await expectError("coach cannot hide a SARM in the note", () => addSupp(T, C1, "Whey Protein", "1 scoop", "stack with RAD-140"));
  await expectError("coach cannot put Thai-named hormone in", () => addSupp(T, C1, "โกรทฮอร์โมน", "2 IU"));
  await expectError("other coach cannot add for C1", () => addSupp(T2, C1, "Vitamin D3", "1,000 IU"));
  await expectError("client cannot add own supplement", () => addSupp(C1, C1, "Vitamin D3", "1,000 IU"));
  ok((await asUser(C1, () => db.query("select id from supplements"))).rows.length === 2, "client reads own supplements");
  ok((await asUser(C2, () => db.query("select id from supplements"))).rows.length === 0, "other client reads none");
  ok((await asUser(C1, () => db.query("update supplements set dose='50 g' where id=$1", [sCreatine]))).rowCount === 0, "client cannot change the dose");
  await expectError("coach cannot change the dose to a drug later", () => asUser(T, () => db.query("update supplements set name='Anavar' where id=$1", [sCreatine])));

  const tick = (who, supp, date) => asUser(who, () => db.query(`insert into supplement_logs (supplement_id, client_id, log_date) values ($1,$2,${date})`, [supp, who]));
  await tick(C1, sCreatine, "th_today()");
  await tick(C1, sCreatine, "th_today() - 1");
  ok(true, "client ticks today and yesterday");
  await expectError("tick for tomorrow refused", () => tick(C1, sCreatine, "th_today() + 1"));
  await expectError("tick 10 days back refused", () => tick(C1, sCreatine, "th_today() - 10"));
  await expectError("tick twice on one day refused", () => tick(C1, sCreatine, "th_today()"));
  await expectError("other client cannot tick C1's supplement", () => tick(C2, sCreatine, "th_today()"));
  const sNew = (await addSupp(T, C1, "Vitamin D3", "1,000 IU", null, "th_today()")).rows[0].id;
  await expectError("tick before the coach added it refused", () => tick(C1, sNew, "th_today() - 1"));
  ok((await asUser(T, () => db.query("select * from supplement_logs"))).rows.length === 2, "coach reads the ticks");
  ok((await asUser(T2, () => db.query("select * from supplement_logs"))).rows.length === 0, "other coach reads none");
  await asUser(T, () => db.query("update supplements set active=false where id=$1", [sNew]));
  ok((await db.query("select stopped_on is not null s from supplements where id=$1", [sNew])).rows[0].s, "stopping records the stop date");
  await expectError("stopped supplement cannot be ticked", () => tick(C1, sNew, "th_today()"));
  ok((await asUser(C1, () => db.query("delete from supplement_logs where supplement_id=$1 and log_date=th_today()", [sCreatine]))).rowCount === 1, "client unticks today");

  // ================= phase B3: athlete package =================
  const lab = (who, client, extra = "", cols = "hct, hb", vals = "45.2, 15.1") =>
    asUser(who, () => db.query(`insert into lab_results (client_id, test_date, ${cols}${extra ? ", file_path" : ""}) values ($1, th_today() - 3, ${vals}${extra ? ", $2" : ""}) returning id`, extra ? [client, extra] : [client]));
  await expectError("standard client cannot add blood tests", () => lab(C1, C1));
  ok((await asUser(C1, () => db.query("select count(*)::int n from packages where tier='athlete'"))).rows[0].n === 3, "3 athlete packages offered");
  const athletePkg = (await db.query("select id from packages where tier='athlete' order by sort_order limit 1")).rows[0].id;
  await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '1 day', now() + interval '29 days')", [C1, athletePkg]);
  const labId = (await lab(C1, C1)).rows[0].id;
  ok(!!labId, "athlete records a blood test");
  await expectError("future test date refused", () => asUser(C1, () => db.query("insert into lab_results (client_id, test_date, hct) values ($1, th_today() + 2, 45)", [C1])));
  await expectError("impossible hematocrit refused", () => lab(C1, C1, "", "hct", "450"));
  await expectError("a test with no values refused", () => asUser(C1, () => db.query("insert into lab_results (client_id, test_date) values ($1, th_today())", [C1])));
  await expectError("lab file outside own folder refused", () => lab(C1, C1, `${C2}/lab.pdf`));
  await expectError("coach cannot write a blood test", () => lab(T, C1));
  ok((await asUser(T, () => db.query("select id from lab_results"))).rows.length === 1, "coach reads the blood test");
  ok((await asUser(T2, () => db.query("select id from lab_results"))).rows.length === 0, "other coach reads none");
  await asUser(C1, () => db.query("insert into bp_logs (client_id, sys, dia, pulse) values ($1, 138, 88, 70)", [C1]));
  ok(true, "athlete records blood pressure");
  await expectError("systolic below diastolic refused", () => asUser(C1, () => db.query("insert into bp_logs (client_id, sys, dia) values ($1, 80, 90)", [C1])));
  await expectError("standard client cannot record blood pressure", () => asUser(C2, () => db.query("insert into bp_logs (client_id, sys, dia) values ($1, 120, 80)", [C2])));
  ok((await asUser(T, () => db.query("select id from bp_logs"))).rows.length === 1, "coach reads blood pressure");

  const med = (await asUser(C1, () => db.query("insert into med_entries (client_id, name, dose, route, start_date, prescriber) values ($1, 'Testosterone (TRT)', 'ตามใบสั่งแพทย์', 'injection', th_today() - 60, 'คลินิกตัวอย่าง') returning id", [C1]))).rows[0].id;
  ok(!!med, "athlete records own prescription");
  await expectError("coach cannot write a medicine entry", () => asUser(T, () => db.query("insert into med_entries (client_id, name, start_date) values ($1, 'x', th_today())", [C1])));
  ok((await asUser(T, () => db.query("update med_entries set dose='500 mg' where id=$1", [med]))).rowCount === 0, "coach cannot change a dose");
  ok((await asUser(T, () => db.query("select id from med_entries"))).rows.length === 1, "coach reads the prescription list");
  await expectError("standard client cannot add medicine entries", () => asUser(C2, () => db.query("insert into med_entries (client_id, name, start_date) values ($1, 'x', th_today())", [C2])));
  const note = (await asUser(T, () => db.query("insert into med_notes (med_id, client_id, author_id, body, ask) values ($1,$2,$3,'Hct สูง ฝากถามแพทย์ผู้สั่งยา',true) returning client_id", [med, C2, T]))).rows[0];
  ok(note.client_id === C1, "note is tied to the entry's owner whatever the coach sends");
  await expectError("other coach cannot comment", () => asUser(T2, () => db.query("insert into med_notes (med_id, client_id, author_id, body) values ($1,$2,$3,'x')", [med, C1, T2])));
  ok((await asUser(C2, () => db.query("select id from med_notes"))).rows.length === 0, "other client reads no notes");
  ok((await asUser(C1, () => db.query("update med_notes set resolved_at=now()"))).rowCount === 0, "client cannot close the coach's question directly");
  const reply = (await asUser(C1, () => db.query("insert into med_notes (med_id, client_id, author_id, body, ask) values ($1,$2,$2,'นัดแพทย์แล้วครับ',true) returning ask", [med, C1]))).rows[0];
  ok(reply.ask === false, "client cannot raise a review flag");
  ok((await db.query("select count(*)::int n from med_notes where ask and resolved_at is null")).rows[0].n === 0, "client reply answers the coach's question");
  await asUser(T, () => db.query("insert into med_notes (med_id, client_id, author_id, body, ask) values ($1,$2,$3,'ขอดูผลรอบหน้า',true)", [med, C1, T]));
  await asUser(C1, () => db.query("update med_entries set note='แพทย์ปรับรอบนัด' where id=$1", [med]));
  ok((await db.query("select count(*)::int n from med_notes where ask and resolved_at is null")).rows[0].n === 0, "editing the entry answers it too");

  // ================= phase B4: monitoring =================
  await asUser(T, () => db.query("insert into flag_snoozes (trainer_id, client_id, kind, until) values ($1,$2,'missed-one', th_today() + 2)", [T, C1]));
  ok(true, "coach marks a to-do as handled");
  await expectError("other coach cannot snooze C1", () => asUser(T2, () => db.query("insert into flag_snoozes (trainer_id, client_id, kind, until) values ($1,$2,'x', th_today())", [T2, C1])));
  await expectError("snooze longer than 14 days refused", () => asUser(T, () => db.query("insert into flag_snoozes (trainer_id, client_id, kind, until) values ($1,$2,'weigh', th_today() + 30)", [T, C1])));
  ok((await asUser(T2, () => db.query("select * from flag_snoozes"))).rows.length === 0, "other coach sees no snoozes");

  const bench = (date) => db.query("select e.sets, e.weight_kg::float w from workout_exercises e join workouts w on w.id=e.workout_id where w.client_id=$1 and w.scheduled_date=$2 and e.name='Bench Press'", [C1, date]);
  await asUser(T, () => db.query("select copy_week($1, '2026-11-09', '2026-11-16', 'plus', 'Hypertrophy W2')", [C1]));
  let b = (await bench("2026-11-16")).rows;
  ok(b.length === 1 && b[0].w === 82.5 && b[0].sets === 4, `copy +2.5 kg: bench 80 → ${b[0]?.w}`);
  ok((await db.query("select count(*)::int n from workouts where client_id=$1 and scheduled_date between '2026-11-16' and '2026-11-22'", [C1])).rows[0].n === 2, "rest day copied too");
  await asUser(T, () => db.query("select copy_week($1, '2026-11-09', '2026-11-16', 'deload', 'Deload')", [C1]));
  b = (await bench("2026-11-16")).rows;
  ok(b.length === 1 && b[0].w === 72.5 && b[0].sets === 3, `deload replaces the unlogged week: ${b[0]?.w} kg × ${b[0]?.sets} sets`);
  ok((await db.query("select count(*)::int n from programs where client_id=$1 and start_date='2026-11-16'", [C1])).rows[0].n === 1, "replaced week leaves no empty program behind");
  const w16 = (await db.query("select e.id from workout_exercises e join workouts w on w.id=e.workout_id where w.client_id=$1 and w.scheduled_date='2026-11-16' limit 1", [C1])).rows[0].id;
  await asUser(C1, () => db.query("insert into set_logs (workout_exercise_id, client_id, set_number, reps, weight_kg) values ($1,$2,1,8,72.5)", [w16, C1]));
  await asUser(T, () => db.query("select copy_week($1, '2026-11-09', '2026-11-16', 'same', 'Again')", [C1]));
  b = (await bench("2026-11-16")).rows;
  ok(b.length === 1 && b[0].w === 72.5, "a day the client already logged is kept");
  await expectError("copy to the same week refused", () => asUser(T, () => db.query("select copy_week($1, '2026-11-09', '2026-11-09', 'same', 'x')", [C1])));
  await expectError("copy from an empty week refused", () => asUser(T, () => db.query("select copy_week($1, '2026-10-26', '2026-11-30', 'same', 'x')", [C1])));
  await expectError("other coach cannot copy", () => asUser(T2, () => db.query("select copy_week($1, '2026-11-09', '2026-11-23', 'same', 'x')", [C1])));
  await expectError("client cannot copy", () => asUser(C1, () => db.query("select copy_week($1, '2026-11-09', '2026-11-23', 'same', 'x')", [C1])));

  const rest17 = (await db.query("select id from workouts where client_id=$1 and scheduled_date='2026-11-17'", [C1])).rows[0].id;
  const day = { workout_id: rest17, title: "Arms", notes: "", is_rest_day: false, exercises: [{ name: "Curl", sets: 3, reps: "12", weight_kg: 12 }] };
  await asUser(T, () => db.query("select update_workout_day($1)", [day]));
  ok((await db.query("select count(*)::int n from workout_exercises where workout_id=$1", [rest17])).rows[0].n === 1, "coach turns a rest day into a training day");
  const logged9 = (await db.query("select id from workouts where client_id=$1 and scheduled_date='2026-11-09'", [C1])).rows[0].id;
  await expectError("coach cannot edit a day the client logged", () => asUser(T, () => db.query("select update_workout_day($1)", [{ ...day, workout_id: logged9 }])));
  await expectError("other coach cannot edit the day", () => asUser(T2, () => db.query("select update_workout_day($1)", [day])));
  await expectError("client cannot edit the day", () => asUser(C1, () => db.query("select update_workout_day($1)", [day])));

  // ================= athlete upgrade mid-package =================
  const C3 = await mk("c3@x.com", { role: "client", full_name: "Client Three", invite_code: code });
  const std = (await db.query("select id from packages where tier='standard' order by sort_order limit 1")).rows[0].id;
  const base = (await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '10 days', now() + interval '20 days') returning id, current_period_end", [C3, std])).rows[0];
  await expectError("standard client cannot log blood pressure yet", () => asUser(C3, () => db.query("insert into bp_logs (client_id, sys, dia) values ($1, 120, 80)", [C3])));
  await expectError("client cannot create an upgrade row", () => asUser(C3, () => db.query("insert into subscriptions (client_id, package_id, status, upgrade_of) values ($1,$2,'active',$3)", [C3, athletePkg, base.id])));
  await db.query("insert into subscriptions (client_id, package_id, status, upgrade_of, current_period_start, current_period_end) values ($1,$2,'active',$3, now(), $4)", [C3, athletePkg, base.id, base.current_period_end]);
  await asUser(C3, () => db.query("insert into bp_logs (client_id, sys, dia) values ($1, 120, 80)", [C3]));
  ok(true, "athlete features open as soon as the upgrade is active");
  ok((await asUser(C3, () => db.query("select upgrade_of from subscriptions where upgrade_of is not null"))).rows.length === 1, "client sees the upgrade on own subscriptions");
  await expectError("a package cannot be upgraded twice (second paid checkout)", () => db.query("insert into subscriptions (client_id, package_id, status, upgrade_of, current_period_start, current_period_end) values ($1,$2,'active',$3, now(), $4)", [C3, athletePkg, base.id, base.current_period_end]));
  await db.query("insert into subscriptions (client_id, package_id, status, upgrade_of, current_period_end) values ($1,$2,'pending',$3,$4)", [C3, athletePkg, base.id, base.current_period_end]);
  ok(true, "an unpaid upgrade checkout can still exist alongside");
  // ================= admin back office =================
  const A = await mk("admin@x.com", { role: "admin", full_name: "Sneaky" });
  ok((await db.query("select role from profiles where id=$1", [A])).rows[0].role === "client", "sign-up cannot create an admin (becomes client)");
  await expectError("a user cannot make themselves admin", () => asUser(A, () => db.query("update profiles set role='admin' where id=$1", [A])));
  await expectError("a user cannot lift their own suspension", () => asUser(C1, () => db.query("update profiles set suspended_at=null where id=$1", [C1])));
  await db.query("update profiles set role='admin', full_name='Admin' where id=$1", [A]); // how the first admin is made (README)
  ok((await asUser(A, () => db.query("select my_role() r"))).rows[0].r === "admin", "admin role recognised");
  for (const [label, sql] of [
    ["admin_user_list", "select * from admin_user_list()"], ["admin_overview", "select admin_overview()"],
    ["admin_user_auth", `select * from admin_user_auth('${C1}')`], ["admin_assign_trainer", `select admin_assign_trainer('${C1}', '${T2}')`],
    ["admin_erase_user", `select admin_erase_user('${C2}')`],
  ])
    await expectError(`browser cannot call ${label}, even signed in as admin`, () => asUser(A, () => db.query(sql)));
  await expectError("browser cannot read the audit log", () => asUser(A, () => db.query("select * from admin_audit")));
  await expectError("browser cannot write the audit log", () => asUser(A, () => db.query("insert into admin_audit (action, target_type) values ('x','y')")));
  ok((await asUser(A, () => db.query("select id from profiles"))).rows.length === 1, "admin has no extra row access in the browser (server only)");

  const list = (await asService(() => db.query("select * from admin_user_list('client one')"))).rows;
  ok(list.length === 1 && list[0].email === "c1@x.com" && list[0].trainer_id === T, "server lists users with email and coach");
  ok(Number((await asService(() => db.query("select * from admin_user_list(null, 'trainer')"))).rows[0].total) === 2, "filter by role with a total count");
  ok((await asService(() => db.query(`select * from admin_user_list('${code}')`))).rows[0]?.id === T, "find a coach by invite code");
  const ov = (await asService(() => db.query("select admin_overview() o"))).rows[0].o;
  ok(ov.trainers === 2 && ov.clients >= 3 && ov.active_subs >= 1, `overview counts (${ov.trainers} coaches, ${ov.clients} clients, ${ov.active_subs} active)`);

  await asService(() => db.query("select admin_assign_trainer($1, $2)", [C1, T2]));
  ok((await db.query("select trainer_id from coaching_relationships where client_id=$1 and status='active'", [C1])).rows[0].trainer_id === T2, "admin moves a client to another coach");
  ok((await db.query("select status from coaching_relationships where client_id=$1 and trainer_id=$2", [C1, T])).rows[0].status === "ended", "old relationship kept as ended");
  await asService(() => db.query("select admin_assign_trainer($1, $2)", [C1, T]));
  ok((await db.query("select count(*)::int n from coaching_relationships where client_id=$1 and status='active'", [C1])).rows[0].n === 1, "moving back reuses the old relationship");
  await expectError("cannot assign a client as coach", () => asService(() => db.query("select admin_assign_trainer($1, $2)", [C1, C2])));

  await db.query("update profiles set suspended_at=now() where id=$1", [T2]);
  const C4 = await mk("c4@x.com", { role: "client", full_name: "Client Four", invite_code: code2 });
  ok((await db.query("select count(*)::int n from coaching_relationships where client_id=$1", [C4])).rows[0].n === 0, "suspended coach's code does not link at sign-up");
  await expectError("suspended coach's code cannot be joined", () => asUser(C4, () => db.query("select join_trainer($1)", [code2])));
  await expectError("suspended coach cannot withdraw", () => asUser(T2, () => db.query("select request_payout(50000)")));
  await expectError("cannot assign a suspended coach", () => asService(() => db.query("select admin_assign_trainer($1, $2)", [C4, T2])));

  await asService(() => db.query("insert into admin_audit (admin_id, action, target_type, target_id) values ($1, 'view_health', 'user', $2)", [A, C1]));
  ok(true, "server records an audit entry");
  await expectError("audit entries cannot be edited", () => asService(() => db.query("update admin_audit set action='x'")));
  await expectError("audit entries cannot be deleted", () => asService(() => db.query("delete from admin_audit")));

  const paidBefore = (await db.query("select count(*)::int n from subscriptions where client_id=$1", [C3])).rows[0].n;
  await db.query("insert into client_intakes (client_id) values ($1) on conflict do nothing", [C3]);
  await asService(() => db.query("select admin_erase_user($1)", [C3]));
  const gone = (await db.query("select (select count(*) from client_intakes where client_id=$1)::int + (select count(*) from bp_logs where client_id=$1)::int n, (select full_name from profiles where id=$1) name, (select suspended_at is not null from profiles where id=$1) s", [C3])).rows[0];
  ok(gone.n === 0 && gone.name === "ผู้ใช้ที่ลบข้อมูลแล้ว" && gone.s, "erasure removes health data, anonymises and suspends");
  ok((await db.query("select count(*)::int n from subscriptions where client_id=$1", [C3])).rows[0].n === paidBefore, "erasure keeps payment records");
  await expectError("an admin cannot be erased from the back office", () => asService(() => db.query("select admin_erase_user($1)", [A])));

  // ================= trainer approval =================
  const P = await mk("pending@x.com", { role: "trainer", full_name: "Pending Coach" });
  const pcode = (await db.query("select invite_code from profiles where id=$1", [P])).rows[0].invite_code;
  const C5 = await mk("c5@x.com", { role: "client", full_name: "Client Five", invite_code: pcode });
  ok((await db.query("select count(*)::int n from coaching_relationships where client_id=$1", [C5])).rows[0].n === 0, "a waiting coach's code does not link at sign-up");
  await expectError("a waiting coach's code cannot be joined", () => asUser(C5, () => db.query("select join_trainer($1)", [pcode])));
  await expectError("a waiting coach cannot be assigned by the admin", () => asService(() => db.query("select admin_assign_trainer($1, $2)", [C5, P])));
  await expectError("a waiting coach cannot withdraw", () => asUser(P, () => db.query("select request_payout(50000)")));
  const app = "insert into trainer_applications (trainer_id, certification, experience_years, social_url) values ($1, $2, $3, $4)";
  await asUser(P, () => db.query(app, [P, "ISSA CPT", 3, "https://instagram.com/coach"]));
  ok(true, "a waiting coach sends an application");
  await expectError("application for someone else refused", () => asUser(P, () => db.query(app, [T, "x", 1, null])));
  await expectError("a client cannot apply", () => asUser(C5, () => db.query(app, [C5, "ISSA CPT", 1, null])));
  await expectError("an approved coach cannot apply again", () => asUser(T, () => db.query(app, [T, "ISSA CPT", 1, null])));
  await expectError("application link must be a web address", () => asUser(P, () => db.query("update trainer_applications set social_url='javascript:alert(1)' where trainer_id=$1", [P])));
  await expectError("applicant cannot backdate the application", () => asUser(P, () => db.query("update trainer_applications set submitted_at='2020-01-01' where trainer_id=$1", [P])));
  ok((await asUser(T, () => db.query("select * from trainer_applications"))).rows.length === 0, "other coaches cannot read applications");
  ok((await asService(() => db.query("select * from admin_user_list(null, null, 'pending')"))).rows.map((r) => r.id).join() === P, "back office lists the waiting coach");
  ok((await asService(() => db.query("select admin_overview() o"))).rows[0].o.trainers_pending === 1, "overview counts waiting coaches");
  await expectError("a waiting coach cannot approve themselves", () => asUser(P, () => db.query("update profiles set approved_at=now() where id=$1", [P])));
  await asService(() => db.query("update profiles set approved_at=now() where id=$1", [P]));
  await asUser(C5, () => db.query("select join_trainer($1)", [pcode]));
  ok((await db.query("select trainer_id from coaching_relationships where client_id=$1 and status='active'", [C5])).rows[0]?.trainer_id === P, "after approval the code works");
  ok((await asUser(P, () => db.query("update trainer_applications set certification='x2' where trainer_id=$1", [P]))).rowCount === 0, "the application is frozen after approval");

  // ================= coach changes, suspension and pending: access follows the active coach =================
  const relP = (await db.query("select id from coaching_relationships where client_id=$1 and status='active'", [C5])).rows[0].id;
  await asUser(P, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'ยินดีต้อนรับ')", [relP, P]));
  const sP = (await asUser(P, () => db.query("insert into supplements (trainer_id, client_id, name, dose, timing) values ($1,$2,'Fish oil','2 g','meal') returning id", [P, C5]))).rows[0].id;
  await asService(() => db.query("select admin_assign_trainer($1, $2)", [C5, T]));
  ok((await asUser(P, () => db.query("select id from messages where relationship_id=$1", [relP]))).rows.length === 0, "previous coach can no longer read the old chat");
  await expectError("previous coach cannot post in the old chat", () => asUser(P, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'กลับมาไหม')", [relP, P])));
  await expectError("previous coach cannot upload into the old chat", () => asUser(P, () => db.query("insert into storage.objects (bucket_id, name) values ('chat-images', $1)", [`${relP}/x.jpg`])));
  ok((await asUser(C5, () => db.query("select id from messages where relationship_id=$1", [relP]))).rows.length === 1, "the client keeps their own chat history");
  await expectError("the client cannot post into an ended chat", () => asUser(C5, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'hi')", [relP, C5])));
  await expectError("previous coach cannot switch the relationship back on", () => asUser(P, () => db.query("update coaching_relationships set status='active' where id=$1", [relP])));
  await expectError("previous coach cannot pull the client back by inserting", () => asUser(P, () => db.query("insert into coaching_relationships (trainer_id, client_id) values ($1,$2)", [P, C5])));
  ok((await asUser(P, () => db.query("select id from supplements"))).rows.length === 0, "previous coach no longer sees the client's supplements");
  ok((await asUser(T, () => db.query("update supplements set active=false where id=$1", [sP]))).rowCount === 1, "new coach can stop a supplement the previous coach added");

  ok((await asUser(T, () => db.query("select id from workouts where client_id=$1", [C1]))).rows.length > 0, "coach reads client's workouts");
  await db.query("update profiles set suspended_at=now() where id=$1", [T]);
  ok((await asUser(T, () => db.query("select id from workouts where client_id=$1", [C1]))).rows.length === 0, "a suspended coach's session reads nothing (token still valid)");
  await expectError("a suspended coach's session cannot write a program", () => asUser(T, () => db.query("select create_program($1)", [payload])));
  await expectError("a suspended coach's session cannot post in chat", () => asUser(T, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'x')", [rel, T])));
  await db.query("update profiles set suspended_at=null, approved_at=null where id=$1", [T]);
  ok((await asUser(T, () => db.query("select id from body_logs"))).rows.length === 0, "an unapproved coach reads nothing");
  await db.query("update profiles set approved_at=now() where id=$1", [T]);
  ok((await asUser(T, () => db.query("select id from body_logs"))).rows.length > 0, "access comes back when re-approved");

  // ================= files stay in the owner's folder, text has limits, plans stay with their client =================
  await expectError("form-check video from another client's folder refused", () => asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Squat',$2)", [C1, `${C2}/s.mp4`])));
  await expectError("path with .. refused", () => asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Squat',$2)", [C1, `${C1}/../${C2}/s.mp4`])));
  await expectError("meal photo from another folder refused", () => asUser(C1, () => db.query("insert into meal_logs (client_id, log_date, photo_path) values ($1, th_today(), $2)", [C1, `${C2}/a.jpg`])));
  await expectError("body photo from another folder refused", () => asUser(C1, () => db.query("insert into body_logs (client_id, log_date, weight_kg, photo_path) values ($1, th_today(), 70, $2)", [C1, `${C2}/a.jpg`])));
  await expectError("chat picture from another thread refused", () => asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, image_path) values ($1,$2,$3)", [rel, C1, `${rel2}/p.jpg`])));
  await expectError("a 5,000-character message refused", () => asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,$3)", [rel, C1, "ก".repeat(5000)])));
  await expectError("a very long name refused", () => asUser(C1, () => db.query("update profiles set full_name=$2 where id=$1", [C1, "x".repeat(200)])));
  const pC1 = (await db.query("select id from programs where client_id=$1 limit 1", [C1])).rows[0].id;
  await expectError("a day cannot hang on another client's program", () => asUser(T, () => db.query("insert into workouts (program_id, client_id, scheduled_date) values ($1,$2, th_today())", [pC1, C5])));
  await expectError("a coach cannot move a program to another client", () => asUser(T, () => db.query("update programs set client_id=$2 where id=$1", [pC1, C5])));

  // ================= per-trainer terms =================
  await asService(() => db.query("insert into trainer_terms (trainer_id, fee_pct, rank, rank_mode, note, updated_by) values ($1, 12, 'gold', 'floor', 'พาร์ทเนอร์ ISSA', $2)", [T, A]));
  const tt = (await asUser(T, () => db.query("select fee_pct, rank, rank_mode from trainer_terms"))).rows;
  ok(tt.length === 1 && Number(tt[0].fee_pct) === 12 && tt[0].rank === "gold", "coach reads own special terms");
  await expectError("coach cannot read the internal note", () => asUser(T, () => db.query("select note from trainer_terms")));
  await expectError("coach cannot set own fee", () => asUser(T, () => db.query("update trainer_terms set fee_pct=0 where trainer_id=$1", [T])));
  await expectError("coach cannot create own terms", () => asUser(P, () => db.query("insert into trainer_terms (trainer_id, fee_pct) values ($1, 0)", [P])));
  ok((await asUser(P, () => db.query("select trainer_id from trainer_terms"))).rows.length === 0, "other coaches cannot see the terms");
  await expectError("fee above 50% refused", () => asService(() => db.query("update trainer_terms set fee_pct=80 where trainer_id=$1", [T])));
  await expectError("empty terms refused", () => asService(() => db.query("insert into trainer_terms (trainer_id) values ($1)", [P])));

  // suspension reasons are private to the account
  await db.query("update profiles set suspended_at=now(), suspended_reason='ภายใน: ร้องเรียนจากลูกค้า' where id=$1", [T]);
  await expectError("a client cannot read the coach's suspension reason", () => asUser(C1, () => db.query("select suspended_reason from profiles where id=$1", [T])));
  ok((await asUser(T, () => db.query("select my_suspension_reason() r"))).rows[0].r === "ภายใน: ร้องเรียนจากลูกค้า", "the account itself can read its reason");
  ok((await asUser(C1, () => db.query("select id, full_name, suspended_at from profiles where id=$1", [T]))).rows.length === 1, "safe profile columns still readable");
  await db.query("update profiles set suspended_at=null, suspended_reason=null where id=$1", [T]);

  // ================= review follow-up =================
  const supp = (name, dose = "1", note = null) => asUser(T, () => db.query("insert into supplements (trainer_id, client_id, name, dose, timing, note) values ($1,$2,$3,$4,'meal',$5)", [T, C1, name, dose, note]));
  for (const bad of ["Test E 250 mg/wk IM", "Sustanon 250", "Deca", "Primo", "Proviron", "Winny", "Var", "Superdrol", "Retatrutide", "T\u0435stosterone", "Testos\u200bterone", "ＴＥＳＴＯＳＴＥＲＯＮＥ", "Nandrolone decanoate", "ซัสตานอน"])
    await expectError(`supplement refused: ${JSON.stringify(bad)}`, () => supp(bad));
  for (const okName of ["Vitamin D3", "Omega-3 Fish Oil", "Magnesium Glycinate", "Ashwagandha", "Electrolytes", "Caffeine"]) {
    await supp(okName, okName === "Vitamin D3" ? "1,000 IU" : "1 serving");
  }
  ok(true, "ordinary supplements still accepted (vitamin D 1,000 IU, omega-3, magnesium, ashwagandha, electrolytes, caffeine)");
  const planC1 = (await db.query("select id from meal_plans where client_id=$1 limit 1", [C1])).rows[0].id;
  await expectError("a drug cannot be written into a meal", () => asUser(T, () => db.query("insert into meals (meal_plan_id, client_id, scheduled_date, slot, name, description) values ($1,$2,th_today(),'pre_workout','Pre-workout','Anavar 20 mg')", [planC1, C1])));
  await expectError("a drug cannot be written into an exercise", () => asUser(T, () => db.query("insert into workout_exercises (workout_id, name, sets, reps, notes) values ((select id from workouts where client_id=$1 limit 1),'Bench',3,'8','ก่อนเล่น Test E')", [C1])));
  await expectError("a drug cannot be written into a program title via the RPC", () => asUser(T, () => db.query("select create_program($1)", [{ ...payload, title: "Cycle: Tren + Test" }])));
  await asUser(T, () => db.query("insert into meals (meal_plan_id, client_id, scheduled_date, slot, name, description) values ($1,$2,th_today(),'post_workout','ข้าว+อกไก่','ช่วง anabolic window ช่วยฮอร์โมนฟื้นตัว')", [planC1, C1]));
  ok(true, "everyday words (anabolic window, ฮอร์โมน) still fine in a meal note");

  const fcForged = await asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path, created_at) values ($1,'Squat',$2, now() - interval '3 days')", [C1, `${C1}/old.mp4`])).catch((e) => e);
  ok(fcForged instanceof Error, "client cannot backdate a clip");
  await expectError("client cannot insert a clip already scored", () => asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path, score) values ($1,'Squat',$2,10)", [C1, `${C1}/x.mp4`])));
  await expectError("client cannot forge coach feedback on a meal photo", () => asUser(C1, () => db.query("insert into meal_logs (client_id, log_date, photo_path, trainer_feedback) values ($1, th_today(), $2, 'เยี่ยม')", [C1, `${C1}/m.jpg`])));
  await expectError("client cannot post a message already read", () => asUser(C1, () => db.query("insert into messages (relationship_id, sender_id, body, read_at) values ($1,$2,'x', now())", [rel, C1])));
  const fc2 = (await asUser(C1, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Deadlift',$2) returning id", [C1, `${C1}/d.mp4`]))).rows[0].id;
  await asUser(T, () => db.query("update form_checks set status='reviewed', score=8, reviewed_at=now() - interval '5 days' where id=$1", [fc2]));
  ok((await db.query("select reviewed_at > now() - interval '1 minute' r from form_checks where id=$1", [fc2])).rows[0].r, "review time is the database clock, not the coach's");

  await expectError("a coach cannot upload into the client file buckets", () => asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('medical-docs', $1)", [`${T}/copy.pdf`])));
  await db.query("update profiles set suspended_at=now() where id=$1", [C2]);
  await expectError("a suspended client cannot upload", () => asUser(C2, () => db.query("insert into storage.objects (bucket_id, name) values ('form-videos', $1)", [`${C2}/x.mp4`])));
  await db.query("update profiles set suspended_at=null where id=$1", [C2]);
  ok((await asUser(C5, () => db.query("select phone, invite_code from profiles where id=$1", [P]))).rows.length === 0, "an ex-client no longer reads the former coach's phone and code");

  await asService(() => db.query("select admin_erase_user($1)", [P]));
  const erased = (await db.query("select erased_at is not null e, (select count(*)::int from trainer_applications where trainer_id=$1) a from profiles where id=$1", [P])).rows[0];
  ok(erased.e && erased.a === 0, "erasing a coach removes the application and marks the account erased");

  // ---------------------------------------------------------------- launch + PDPA (20261112000000_launch_pdpa.sql)
  // consents at sign-up
  const L = await mk("legal@x.com", { role: "client", full_name: "Legal Client", legal: "terms@1.0,privacy@1.0,bogus@9,trainer@x y", ua: "Mozilla/5.0 test" });
  const lp = (await db.query("select legal_accepted from profiles where id=$1", [L])).rows[0];
  ok(lp.legal_accepted === "terms@1.0,privacy@1.0", `sign-up records the accepted documents (${lp.legal_accepted})`);
  const lc = (await db.query("select kind, version, source, user_agent from consents where user_id=$1 order by id", [L])).rows;
  ok(lc.length === 2 && lc[0].kind === "terms" && lc[0].source === "signup" && lc[0].user_agent === "Mozilla/5.0 test", "consent rows carry the version, the source and the browser");
  ok((await db.query("select legal_accepted from profiles where id=$1", [C2])).rows[0].legal_accepted === null, "an account that accepted nothing has no legal_accepted");
  // 20261113000000_signup_consents.sql: every document ticked at sign-up is recorded
  const LA = await mk("legal-all@x.com", { role: "client", full_name: "All Docs", legal: "terms@1.0,privacy@1.0,disclaimer@1.0,refund@1.0,health@1.0,terms@1.0", ua: "UA" });
  const la = (await db.query("select kind, source from consents where user_id=$1 order by id", [LA])).rows;
  ok(la.map((r) => r.kind).join(",") === "terms,privacy,disclaimer,refund,health" && la.every((r) => r.source === "signup"), `all five client documents recorded once each (${la.map((r) => r.kind).join(",")})`);
  ok((await db.query("select legal_accepted from profiles where id=$1", [LA])).rows[0].legal_accepted === "terms@1.0,privacy@1.0", "only terms + privacy gate the app; the health consent stays withdrawable");
  const LT = await mk("legal-tr@x.com", { role: "trainer", full_name: "Trainer Docs", legal: "terms@1.0,privacy@1.0,trainer@1.0" });
  ok((await db.query("select legal_accepted from profiles where id=$1", [LT])).rows[0].legal_accepted === "terms@1.0,privacy@1.0,trainer@1.0", "a trainer's sign-up records the trainer agreement");
  await expectError("a user cannot set legal_accepted directly", () => asUser(C2, () => db.query("update profiles set legal_accepted='terms@1.0,privacy@1.0' where id=$1", [C2])));
  await expectError("a user cannot insert a consent row directly", () => asUser(C2, () => db.query("insert into consents (user_id, kind, version) values ($1,'terms','1.0')", [C2])));
  await asUser(C2, () => db.query("select record_consents('terms@1.0,privacy@1.0', 'accept-page', 'UA')"));
  ok((await db.query("select legal_accepted from profiles where id=$1", [C2])).rows[0].legal_accepted === "terms@1.0,privacy@1.0", "accepting on the accept page updates legal_accepted");
  await asUser(C2, () => db.query("select record_consents('refund@1.0', 'checkout', null)"));
  ok((await db.query("select legal_accepted from profiles where id=$1", [C2])).rows[0].legal_accepted === "terms@1.0,privacy@1.0", "a refund-policy consent leaves legal_accepted alone");
  await expectError("an empty or unknown consent is refused", () => asUser(C2, () => db.query("select record_consents('admin@1', 'x', null)")));
  ok((await asUser(C2, () => db.query("select user_id from consents"))).rows.every((r) => r.user_id === C2), "a user reads only their own consents");
  await expectError("anon cannot record consents", () => db.query("begin; set local role anon; select record_consents('terms@1.0','x',null); commit;").catch(async (e) => { await db.query("rollback"); throw e; }));

  // health consent withdrawal
  await asUser(C1, () => db.query("select record_consents('health@1.0,disclaimer@1.0', 'intake', null)"));
  await asUser(C1, () => db.query("insert into client_intakes (client_id, consent_at, health_done_at, conditions) values ($1, now(), now(), 'หอบหืด') on conflict (client_id) do update set conditions = excluded.conditions", [C1]));
  await db.query("insert into bp_logs (client_id, sys, dia) values ($1, 120, 80)", [C1]);
  ok((await asUser(T, () => db.query("select 1 from client_intakes where client_id=$1", [C1]))).rows.length === 1, "the coach reads the intake before withdrawal");
  await expectError("a coach cannot withdraw a health consent", () => asUser(T, () => db.query("select withdraw_health_consent()")));
  await asUser(C1, () => db.query("select withdraw_health_consent()"));
  const wd = (await db.query("select (select count(*)::int from client_intakes where client_id=$1) i, (select count(*)::int from bp_logs where client_id=$1) b, (select count(*)::int from consents where user_id=$1 and kind='health' and withdrawn_at is null) h, (select count(*)::int from consents where user_id=$1 and kind='health' and withdrawn_at is not null) w", [C1])).rows[0];
  ok(wd.i === 0 && wd.b === 0 && wd.h === 0 && wd.w === 1, "withdrawing deletes the intake and health logs and marks the consent withdrawn");

  // data-subject requests
  const dr = (await asUser(C2, () => db.query("select request_data_action('delete', 'ลบทั้งหมด') id"))).rows[0].id;
  ok(!!dr, "a user asks for deletion");
  await expectError("a second open delete request is refused", () => asUser(C2, () => db.query("select request_data_action('delete', null)")));
  await expectError("an unknown request kind is refused", () => asUser(C2, () => db.query("select request_data_action('hack', null)")));
  const due = (await db.query("select round(extract(epoch from due_at - created_at) / 86400) d from data_requests where id=$1", [dr])).rows[0].d;
  ok(Number(due) === 30, `the answer is due in 30 days (${due})`);
  ok((await asUser(C1, () => db.query("select * from data_requests where user_id=$1", [C2]))).rows.length === 0, "another user cannot see the request");
  await expectError("a user cannot mark their own request done", () => asUser(C2, () => db.query("update data_requests set status='done' where id=$1", [dr])));
  const ex = (await asUser(C1, () => db.query("select request_data_action('export') id"))).rows[0].id;
  ok((await db.query("select status from data_requests where id=$1", [ex])).rows[0].status === "done", "a download is logged as answered at once");
  await expectError("someone else cannot cancel the request", () => asUser(C1, () => db.query("select cancel_data_request($1)", [dr])));
  await asService(() => db.query("select admin_erase_user($1)", [C2]));
  ok((await db.query("select status from data_requests where id=$1", [dr])).rows[0].status === "done", "erasing the account closes the delete request");
  const L2 = await mk("legal2@x.com", { role: "client", full_name: "Legal Two" });
  const dr2 = (await asUser(L2, () => db.query("select request_data_action('correct', 'แก้ชื่อ') id"))).rows[0].id;
  await asUser(L2, () => db.query("select cancel_data_request($1)", [dr2]));
  ok((await db.query("select status from data_requests where id=$1", [dr2])).rows[0].status === "canceled", "a user cancels their own open request");

  // breaches, email log and counters are server-only
  await expectError("users cannot read the breach log", () => asUser(T, () => db.query("select * from data_breaches")));
  await expectError("users cannot read the email log", () => asUser(L, () => db.query("select * from email_log")));
  await expectError("users cannot touch the receipt counters", () => asUser(L, () => db.query("update receipt_counters set last = 0")));
  await asService(() => db.query("insert into data_breaches (detected_at, summary, risk) values (now(), 'ทดสอบเหตุการณ์', 'risk')"));
  ok((await asService(() => db.query("select admin_overview() o"))).rows[0].o.breaches_open === 1, "the overview counts open breaches");

  // receipts
  const pkL = (await db.query("select id from packages where tier = 'standard' order by sort_order limit 1")).rows[0].id;
  const subL = (await db.query("insert into subscriptions (client_id, package_id) values ($1,$2) returning id", [L, pkL])).rows[0].id;
  const pay1 = (await db.query("insert into payments (subscription_id, client_id, amount_satang, provider) values ($1,$2,99000,'mock') returning id", [subL, L])).rows[0].id;
  const pay2 = (await db.query("insert into payments (subscription_id, client_id, amount_satang, provider) values ($1,$2,99000,'mock') returning id", [subL, L])).rows[0].id;
  ok((await db.query("select receipt_no from payments where id=$1", [pay1])).rows[0].receipt_no === null, "a pending payment has no receipt number");
  await db.query("update payments set status='succeeded', paid_at=now() where id=$1", [pay2]);
  await db.query("update payments set status='succeeded', paid_at=now() where id=$1", [pay1]);
  const r1 = (await db.query("select receipt_no, receipt_name from payments where id=$1", [pay1])).rows[0];
  const r2 = (await db.query("select receipt_no from payments where id=$1", [pay2])).rows[0];
  const be = new Date().getFullYear() + 543;
  ok(/^RC\d{4}-\d{6}$/.test(r1.receipt_no) && r1.receipt_no.startsWith(`RC${be}-`) && r1.receipt_name === "Legal Client", `receipt number in the Buddhist year with the payer's name (${r1.receipt_no})`);
  ok(Number(r1.receipt_no.slice(-6)) === Number(r2.receipt_no.slice(-6)) + 1, `numbers follow the order of payment (${r2.receipt_no} → ${r1.receipt_no})`);
  await db.query("update payments set status='refunded' where id=$1", [pay1]);
  ok((await db.query("select receipt_no from payments where id=$1", [pay1])).rows[0].receipt_no === r1.receipt_no, "a refund keeps the receipt number");
  ok((await asUser(L, () => db.query("select receipt_no from payments where id=$1", [pay2]))).rows[0].receipt_no === r2.receipt_no, "the client reads their receipt number");
  await expectError("a client cannot write a receipt number", () => asUser(L, () => db.query("update payments set receipt_no='X' where id=$1", [pay2])));

  // daily maintenance
  const pkEnd = (await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '31 days', now() - interval '1 day') returning id", [L, pkL])).rows[0].id;
  const pkOld = (await db.query("insert into subscriptions (client_id, package_id, created_at) values ($1,$2, now() - interval '40 days') returning id", [L, pkL])).rows[0].id;
  await expectError("users cannot run the maintenance job", () => asUser(L, () => db.query("select daily_maintenance()")));
  await expectError("users cannot list expiring memberships", () => asUser(T, () => db.query("select * from expiring_memberships(7)")));
  const dm = (await asService(() => db.query("select daily_maintenance() r"))).rows[0].r;
  const st = async (id) => (await db.query("select status from subscriptions where id=$1", [id])).rows[0].status;
  ok(await st(pkEnd) === "expired" && await st(pkOld) === "canceled" && await st(subL) === "pending", `ended package → expired, 30-day-old checkout → canceled, a fresh one stays (${JSON.stringify(dm)})`);
  ok((await st(sub1)) === "active", "a package still running stays active");
  const again = (await asService(() => db.query("select daily_maintenance() r"))).rows[0].r;
  ok(again.expired === 0 && again.abandoned === 0, "running it twice changes nothing more");
  await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '25 days', now() + interval '5 days')", [L2, pkL]);
  const exp7 = (await asService(() => db.query("select * from expiring_memberships(7)"))).rows;
  const exp3 = (await asService(() => db.query("select * from expiring_memberships(3)"))).rows;
  ok(exp7.some((r) => r.client_id === L2 && r.email === "legal2@x.com") && exp7.every((r) => r.client_id !== L) && !exp3.some((r) => r.client_id === L2),
    "expiring memberships lists a package ending within the window and skips one already over");
  const q = await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() + interval '5 days', now() + interval '35 days') returning id", [L2, pkL]);
  ok(!(await asService(() => db.query("select * from expiring_memberships(7)"))).rows.some((r) => r.client_id === L2), "a renewal already queued means no reminder");
  ok(!!q.rows[0].id, "renewal row created");

  // ================= 20261114000000_feature_switches.sql: admin-controlled switches =================
  const anonRead = async (sql) => {
    await db.query("begin");
    try { await db.query("set local role anon"); const r = await db.query(sql); await db.query("commit"); return r; }
    catch (e) { await db.query("rollback"); throw e; }
  };
  ok((await anonRead("select enabled from feature_switches where key='athlete'")).rows[0]?.enabled === true, "visitors read the switches (athlete starts on)");
  ok((await asUser(C1, () => db.query("select public.feature_on('athlete') a, public.feature_on('nope') b"))).rows[0].a === true, "feature_on reads the switch");
  ok((await asUser(C1, () => db.query("select public.feature_on('nope') b"))).rows[0].b === false, "an unknown switch counts as off");
  await expectError("a client cannot turn a switch off", () => asUser(C1, () => db.query("update feature_switches set enabled = false where key='athlete'")));
  await expectError("a coach cannot turn a switch off", () => asUser(T, () => db.query("update feature_switches set enabled = false where key='athlete'")));
  await expectError("an admin's browser session cannot write either (server only)", () => asUser(A, () => db.query("update feature_switches set enabled = false where key='athlete'")));
  await expectError("users cannot add switches", () => asUser(C1, () => db.query("insert into feature_switches (key, enabled) values ('athlete', false)")));
  await expectError("users cannot delete switches", () => asUser(C1, () => db.query("delete from feature_switches")));
  await expectError("only known switches exist", () => asService(() => db.query("insert into feature_switches (key, enabled) values ('free_money', true)")));
  // the server (after requireAdmin) turns athlete off: no new athlete records, existing ones stay readable
  const kept = (await lab(C1, C1)).rows[0].id;
  await asService(() => db.query("update feature_switches set enabled = false, updated_at = now(), updated_by = $1 where key='athlete'", [A]));
  ok((await asUser(C1, () => db.query("select public.my_athlete_access() a"))).rows[0].a === false, "athlete access closes while switched off");
  await expectError("no new blood tests while switched off", () => lab(C1, C1));
  ok((await asUser(C1, () => db.query("select id from lab_results where id = $1", [kept]))).rows.length === 1, "earlier blood tests are kept and readable");
  await asService(() => db.query("update feature_switches set enabled = true where key='athlete'"));
  ok(!!(await lab(C1, C1)).rows[0].id, "switched back on: the athlete records again");

  // ================= 20261115000000_guides.sql: getting-started guides =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261115000000_guides.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261115000000_guides.sql"), "utf8")); // safe to run twice
  const gsw = Object.fromEntries((await anonRead("select key, enabled from feature_switches")).rows.map((x) => [x.key, x.enabled]));
  ok(gsw.athlete === true && gsw.client_tour === false && gsw.coach_tour === false, "guide switches exist and start off");
  await expectError("a client cannot turn a guide on", () => asUser(C1, () => db.query("update feature_switches set enabled = true where key='client_tour'")));
  await expectError("an admin's browser session cannot turn a guide on (server only)", () => asUser(A, () => db.query("update feature_switches set enabled = true where key='coach_tour'")));
  await asService(() => db.query("update feature_switches set enabled = true where key in ('client_tour','coach_tour')"));
  ok((await asUser(C1, () => db.query("select public.feature_on('client_tour') a, public.feature_on('coach_tour') b"))).rows[0].a === true, "the server turns guides on");

  const G1 = await mk("guide1@x.com", { role: "client", full_name: "Guide Client", invite_code: code.toLowerCase() });
  const guide = async (uid) => (await asUser(uid, () => db.query("select public.guide_state() g"))).rows[0].g;
  let gg1 = await guide(G1);
  ok(gg1?.role === "client" && gg1.coach === true && !gg1.intake && !gg1.set && !gg1.checkin && !gg1.meal && !gg1.form && !gg1.chat && !gg1.hidden && !gg1.workouts, "new client: linked to the coach, nothing done yet");
  const relG1 = (await db.query("select id from coaching_relationships where client_id=$1", [G1])).rows[0].id;
  await asUser(G1, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'สวัสดีค่ะโค้ช')", [relG1, G1]));
  ok((await guide(G1)).chat === true, "sending a message completes the chat mission");
  await asUser(G1, () => db.query("select public.set_guide_hidden(true)"));
  ok((await guide(G1)).hidden === true, "the client hides the guide");
  await expectError("users cannot write guide_hidden_at directly", () => asUser(G1, () => db.query("update profiles set guide_hidden_at = null where id=$1", [G1])));
  await asUser(G1, () => db.query("select public.set_guide_hidden(false)"));
  ok((await guide(G1)).hidden === false, "and shows it again");
  ok((await db.query("select guide_hidden_at from profiles where id=$1", [C1])).rows[0].guide_hidden_at === null, "hiding touches only the caller's row");

  const GT = await mk("guidecoach@x.com", { role: "trainer", full_name: "Coach New" });
  await db.query("update profiles set approved_at = now() where id=$1", [GT]);
  const gn = await guide(GT);
  ok(gn?.role === "trainer" && Number(gn.clients) === 0 && !gn.bank && !gn.plan && !gn.form && !gn.meal && !gn.chat && gn.first_client === null && gn.pending_form === null, "new coach: no clients, nothing done");
  const gt = await guide(T);
  ok(gt?.role === "trainer" && Number(gt.clients) >= 2 && typeof gt.bank === "boolean" && !!gt.first_client, "a coach's guide counts only their own clients");
  ok(!JSON.stringify(gn).includes(G1) && JSON.stringify(gt).length > 0, "another coach's clients never show up");
  ok((await guide(A)) === null, "admins have no guide");
  await expectError("visitors cannot read a guide", () => anonRead("select public.guide_state()"));

  // ================= 20261116000000_phase2_foundation.sql: switches, pricing, gyms =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261116000000_phase2_foundation.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261116000000_phase2_foundation.sql"), "utf8")); // safe to run twice
  const sw5 = (await db.query("select key, enabled from feature_switches where key = any($1) order by key", [["ads", "find", "gyms", "onsite", "quests"]])).rows;
  ok(sw5.length === 5 && sw5.every((r) => r.enabled === false), "five new switches, all off");
  ok((await db.query("select enabled from feature_switches where key='athlete'")).rows[0].enabled === true, "the athlete switch is untouched");
  await expectError("switch keys are still checked", () => asService(() => db.query("insert into feature_switches (key, enabled) values ('casino', true)")));
  // pricing: one row, read by signed-in users, written by the server only
  const pr = (await asUser(T, () => db.query("select config from platform_pricing where id = 1"))).rows[0];
  ok(pr && JSON.stringify(pr.config) === "{}", "a coach reads the pricing row (starts empty = the app's defaults)");
  ok((await asUser(C1, () => db.query("select count(*)::int n from platform_pricing"))).rows[0].n === 1, "a client reads it too (the fee table is public in the trainer agreement)");
  await expectError("visitors cannot read pricing", () => anonRead("select config from platform_pricing"));
  await expectError("a coach cannot change the fees", () => asUser(T, () => db.query(`update platform_pricing set config = '{"fee":{}}' where id = 1`)));
  ok((await asUser(T, () => db.query(`update platform_pricing set config = '{"x":1}' where id = 1 returning id`).catch(() => ({ rows: [] })))).rows.length === 0, "…not even through a column it can read");
  await expectError("an admin's browser session cannot change them either", () => asUser(A, () => db.query(`update platform_pricing set config = '{}' where id = 1`)));
  await expectError("there is only one pricing row", () => asService(() => db.query("insert into platform_pricing (id, config) values (2, '{}')")));
  await expectError("the config must be an object", () => asService(() => db.query(`update platform_pricing set config = '[1,2]' where id = 1`)));
  await asService(() => db.query(`update platform_pricing set config = '{"gym":{"feePct":12}}', updated_by = $1, updated_at = now() where id = 1`, [T]));
  ok((await asUser(C1, () => db.query("select config->'gym'->>'feePct' f from platform_pricing"))).rows[0].f === "12", "the server saves the admin's change; everyone reads the new value");
  await expectError("users cannot see who changed the fees", () => asUser(C1, () => db.query("select updated_by from platform_pricing")));
  // gyms: the admin keeps them (server), signed-in users read active ones
  const g1 = (await asService(() => db.query(`insert into gyms (name, area, lat, lng, maps_url, amenities, counter_price_satang) values ('ฟิตฮับ อารีย์', 'อารีย์', 13.7797, 100.5446, 'https://maps.google.com/?q=13.7797,100.5446', '{ฟรีเวท,ซาวน่า}', 15000) returning id`))).rows[0].id;
  const g2 = (await asService(() => db.query(`insert into gyms (name, status) values ('ยิมปิดปรับปรุง', 'hidden') returning id`))).rows[0].id;
  const seen = (await asUser(C1, () => db.query("select id, name, lat, amenities from gyms where id = any($1)", [[g1, g2]]))).rows;
  ok(seen.length === 1 && seen[0].id === g1 && seen[0].lat === 13.7797 && seen[0].amenities.length === 2, "clients see active gyms with their map position, not hidden ones");
  ok((await asUser(T, () => db.query("select count(*)::int n from gyms where id=$1", [g2]))).rows[0].n === 0, "coaches don't see hidden gyms either");
  await expectError("visitors cannot list gyms", () => anonRead("select name from gyms"));
  await expectError("a client cannot add a gym", () => asUser(C1, () => db.query("insert into gyms (name) values ('ยิมปลอม')")));
  ok((await asUser(T, () => db.query("update gyms set name = 'ยิมของฉัน' where id = $1 returning id", [g1]).catch(() => ({ rows: [] })))).rows.length === 0, "a coach cannot rename a gym");
  ok((await asUser(C1, () => db.query("delete from gyms where id = $1 returning id", [g1]).catch(() => ({ rows: [] })))).rows.length === 0, "a client cannot delete a gym");
  await expectError("users cannot read when a gym was created", () => asUser(C1, () => db.query("select created_at from gyms")));
  await expectError("a map position needs both lat and lng", () => asService(() => db.query("insert into gyms (name, lat) values ('ยิมครึ่งพิกัด', 13.7)")));
  await expectError("latitude must be on the map", () => asService(() => db.query("insert into gyms (name, lat, lng) values ('ยิมนอกโลก', 123, 100)")));
  await expectError("the maps link must be https", () => asService(() => db.query("insert into gyms (name, maps_url) values ('ยิมลิงก์แปลก', 'javascript:alert(1)')")));
  await expectError("a gym needs a real name", () => asService(() => db.query("insert into gyms (name) values (' ')")));
  const before = (await db.query("select updated_at from gyms where id=$1", [g1])).rows[0].updated_at;
  await asService(() => db.query("update gyms set open_hours = '06:00–23:00', amenities = null where id = $1", [g1]).catch(() => null));
  const after = (await db.query("select updated_at, amenities from gyms where id=$1", [g1])).rows[0];
  ok(after.updated_at >= before && Array.isArray(after.amenities), "edits stamp updated_at and keep amenities a list");

  // ================= 20261117000000_gym_partner.sql: gym partners =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261117000000_gym_partner.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261117000000_gym_partner.sql"), "utf8")); // safe to run twice
  ok(true, "gym partner migration applies (twice)");
  const GO = await mk("owner@gym.com", { full_name: "Gym Owner" });
  const GS = await mk("desk@gym.com", { full_name: "Front Desk" });
  await asService(() => db.query("insert into gym_staff (gym_id, profile_id, role) values ($1,$2,'owner'),($1,$3,'staff')", [g1, GO, GS]));
  ok((await asUser(GO, () => db.query("select is_gym_staff($1, true) o, is_gym_staff($1) s", [g1]))).rows[0].o === true, "the owner works at the gym (as owner)");
  ok((await asUser(GS, () => db.query("select is_gym_staff($1, true) o, is_gym_staff($1) s", [g1]))).rows.every((r) => r.o === false && r.s === true), "front desk staff work there, but are not the owner");
  ok((await asUser(C1, () => db.query("select is_gym_staff($1) s", [g1]))).rows[0].s === false, "a client does not work there");
  ok((await asUser(GS, () => db.query("select profile_id from gym_staff"))).rows.length === 1, "staff see only their own staff row");
  await expectError("a client cannot make themselves gym staff", () => asUser(C1, () => db.query("insert into gym_staff (gym_id, profile_id, role) values ($1,$2,'owner')", [g1, C1])));
  ok((await asUser(GS, () => db.query("update gym_staff set role='owner' where profile_id=$1 returning 1", [GS]).catch(() => ({ rows: [] })))).rows.length === 0, "staff cannot promote themselves to owner");
  ok((await asUser(GS, () => db.query("select count(*)::int n from gyms where id=$1", [g2]))).rows[0].n === 0, "staff don't see other hidden gyms");

  // products
  const prod = async (kind, name, price, days, entries, active = true) =>
    (await asService(() => db.query("insert into gym_products (gym_id, kind, name, price_satang, days, entries, active) values ($1,$2,$3,$4,$5,$6,$7) returning id", [g1, kind, name, price, days, entries, active]))).rows[0].id;
  const pDay = await prod("day", "บัตรรายวัน", 15000, 30, 1);
  const pMem = await prod("member", "สมาชิก 1 เดือน", 120000, 30, null);
  const pTr = await prod("trainer", "บัตรเทรนเนอร์", 150000, 30, null);
  await prod("pt", "PT 10 ครั้ง", 900000, 90, 10, false);
  ok((await asUser(C1, () => db.query("select count(*)::int n from gym_products"))).rows[0].n === 0, "nothing is on sale until the admin makes the gym a partner");
  await asService(() => db.query("update gyms set partner = true where id=$1", [g1]));
  ok((await asUser(C1, () => db.query("select kind from gym_products order by kind"))).rows.map((r) => r.kind).join() === "day,member,trainer", "clients see the partner's active products, not inactive ones");
  ok((await asUser(GS, () => db.query("select count(*)::int n from gym_products"))).rows[0].n === 4, "staff see all of their gym's products");
  await asService(() => db.query("update gyms set paused = true where id=$1", [g1]));
  ok((await asUser(C1, () => db.query("select count(*)::int n from gym_products"))).rows[0].n === 0, "a paused gym sells nothing");
  await asService(() => db.query("update gyms set paused = false where id=$1", [g1]));
  ok((await asUser(T, () => db.query("select trainer_policy, venue_fee_satang, partner from gyms where id=$1", [g1]))).rows[0].trainer_policy === "member", "outside-trainer policy starts at (ก) membership is enough");
  await expectError("policy must be member, pass or closed", () => asService(() => db.query("update gyms set trainer_policy='maybe' where id=$1", [g1])));
  await expectError("a day pass is one entry", () => prod("day", "บัตร 2 วัน", 20000, 30, 2));
  await expectError("a membership has no entry count", () => prod("member", "สมาชิกนับครั้ง", 100000, 30, 10));
  await expectError("a PT pack needs its sessions", () => prod("pt", "PT ไม่มีครั้ง", 100000, 30, null));
  await expectError("price at least ฿1", () => prod("member", "ฟรี", 0, 30, null));
  await expectError("a client cannot add products", () => asUser(C1, () => db.query("insert into gym_products (gym_id, kind, name, price_satang, days) values ($1,'member','x',100000,30)", [g1])));
  ok((await asUser(GS, () => db.query("update gym_products set price_satang = 100 where id=$1 returning 1", [pMem]).catch(() => ({ rows: [] })))).rows.length === 0, "staff change products through the server only");

  // orders
  const order = async (buyer, product, kind, price, code, extra = "") =>
    (await asService(() => db.query(`insert into gym_orders (gym_id, product_id, buyer_id, kind, name, price_satang, days, entries_total, provider, code) values ($1,$2,$3,$4,'x',$5,30,$6,'mock',$7) returning id`, [g1, product, buyer, kind, price, kind === "day" ? 1 : null, code]))).rows[0].id;
  const o1 = await order(C1, pDay, "day", 15000, "ABCD2345");
  ok((await asUser(C1, () => db.query("select status from gym_orders where id=$1", [o1]))).rows[0]?.status === "pending", "the buyer sees their order while paying");
  ok((await asUser(GS, () => db.query("select count(*)::int n from gym_orders"))).rows[0].n === 0, "the gym does not see unpaid checkouts");
  await expectError("an order is paid only with its fee, hold and dates", () => asService(() => db.query("update gym_orders set status='paid', paid_at=now() where id=$1", [o1])));
  await asService(() => db.query("update gym_orders set status='paid', paid_at=now() - interval '5 days', fee_pct=15, hold_days=3, starts_on=current_date, ends_on=current_date + 29 where id=$1", [o1]));
  ok((await asUser(GS, () => db.query("select code from gym_orders where id=$1", [o1]))).rows[0]?.code === "ABCD2345", "the gym sees paid orders (to check people in)");
  ok((await asUser(C2, () => db.query("select count(*)::int n from gym_orders"))).rows[0].n === 0, "other clients see none");
  ok((await asUser(T, () => db.query("select count(*)::int n from gym_orders"))).rows[0].n === 0, "a coach sees none");
  await expectError("users cannot read the gateway's raw event", () => asUser(C1, () => db.query("select raw_event from gym_orders")));
  ok((await asUser(C1, () => db.query("update gym_orders set entries_used = 0, status = 'paid' where id=$1 returning 1", [o1]).catch(() => ({ rows: [] })))).rows.length === 0, "a buyer cannot change their order");
  await expectError("codes are unique", () => order(C2, pDay, "day", 15000, "ABCD2345"));
  await expectError("codes avoid 0/O/1/I", () => order(C2, pDay, "day", 15000, "ABCD0123"));
  await expectError("entries can't go past the total", () => asService(() => db.query("update gym_orders set entries_used = 2 where id=$1", [o1])));
  const o2 = await order(C1, pMem, "member", 120000, "MEMB2345");
  await asService(() => db.query("update gym_orders set status='paid', paid_at=now(), fee_pct=15, hold_days=3, starts_on=current_date, ends_on=current_date + 29 where id=$1", [o2]));

  // check-ins
  await asService(() => db.query("insert into gym_checkins (gym_id, order_id, buyer_id, kind, used_entry, staff_id) values ($1,$2,$3,'day',true,$4)", [g1, o1, C1, GS]));
  ok((await asUser(C1, () => db.query("select count(*)::int n from gym_checkins"))).rows[0].n === 1, "the buyer sees their check-in");
  ok((await asUser(GO, () => db.query("select count(*)::int n from gym_checkins"))).rows[0].n === 1, "the gym sees its check-ins");
  ok((await asUser(C2, () => db.query("select count(*)::int n from gym_checkins"))).rows[0].n === 0, "other users don't");
  await expectError("staff check people in through the server only", () => asUser(GS, () => db.query("insert into gym_checkins (gym_id, order_id, buyer_id, kind) values ($1,$2,$3,'day')", [g1, o1, C1])));

  // the gym's wallet: ฿150 day pass paid 5 days ago (hold 3) cleared; ฿1,200 membership today pending; fee 15%
  const gbal = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  ok(Number(gbal.available) === 12750 && Number(gbal.pending) === 102000, `gym balance after the 15% fee: available ${gbal.available}, pending ${gbal.pending}`);
  await expectError("users cannot read a gym's balance directly", () => asUser(GO, () => db.query("select * from gym_balance($1)", [g1])));
  await asService(() => db.query("update gym_orders set paid_at = now() - interval '10 days' where id=$1", [o2]));
  await expectError("staff (not owner) cannot withdraw", () => asUser(GS, () => db.query("select request_gym_payout($1, 30000)", [g1])));
  await expectError("no bank account yet", () => asUser(GO, () => db.query("select request_gym_payout($1, 30000)", [g1])));
  await asService(() => db.query("insert into gym_bank_accounts (gym_id, bank_code, account_last4, holder_name, account_enc, updated_by) values ($1,'kbank','4821','บจก. ฟิตฮับ','v1:sealed',$2)", [g1, GO]));
  ok((await asUser(GO, () => db.query("select account_last4 from gym_bank_accounts"))).rows[0]?.account_last4 === "4821", "the owner sees the last 4 digits");
  await expectError("…but never the full (encrypted) number", () => asUser(GO, () => db.query("select account_enc from gym_bank_accounts")));
  ok((await asUser(GS, () => db.query("select count(*)::int n from gym_bank_accounts"))).rows[0].n === 0, "front desk staff don't see the bank account");
  ok((await asUser(GO, () => db.query("update gym_bank_accounts set account_last4='9999' returning 1").catch(() => ({ rows: [] })))).rows.length === 0, "bank changes go through the server (owner check)");
  await expectError("not more than the cleared balance", () => asUser(GO, () => db.query("select request_gym_payout($1, 200000)", [g1])));
  await expectError("at least ฿300", () => asUser(GO, () => db.query("select request_gym_payout($1, 1000)", [g1])));
  const gp = (await asUser(GO, () => db.query("select request_gym_payout($1, 100000) id", [g1]))).rows[0].id;
  const gpRow = (await db.query("select gym_id, trainer_id, account_enc, account_last4 from payouts where id=$1", [gp])).rows[0];
  ok(gpRow.gym_id === g1 && gpRow.trainer_id === null && gpRow.account_enc === "v1:sealed" && gpRow.account_last4 === "4821", "the request carries the gym's encrypted account for the admin");
  ok((await asUser(GO, () => db.query("select amount_satang from payouts where id=$1", [gp]))).rows[0]?.amount_satang === 100000, "the owner sees the gym's payout");
  ok((await asUser(T, () => db.query("select count(*)::int n from payouts where gym_id is not null"))).rows[0].n === 0, "coaches don't see gym payouts");
  await expectError("nobody reads the encrypted account from payouts", () => asUser(GO, () => db.query("select account_enc from payouts")));
  await expectError("…coaches neither", () => asUser(T, () => db.query("select account_enc from payouts")));
  await expectError("a payout belongs to a trainer or a gym", () => asService(() => db.query("insert into payouts (amount_satang, bank_code, account_last4) values (30000,'kbank','1234')")));
  await expectError("…not both", () => asService(() => db.query("insert into payouts (trainer_id, gym_id, amount_satang, bank_code, account_last4) values ($1,$2,30000,'kbank','1234')", [T, g1])));
  const after2 = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  ok(Number(after2.processing) === 100000 && Number(after2.available) === 12750 + 102000 - 100000, "the request is taken off the available balance");
  await expectError("trainers cannot read their own encrypted account either", () => asUser(T, () => db.query("select account_enc from trainer_bank_accounts")));
  ok((await asUser(T, () => db.query("select id, amount_satang, status from payouts limit 1"))).rows !== undefined, "trainer payout list still reads (named columns)");
  // staff who are suspended lose the gym
  await db.query("update profiles set suspended_at = now() where id=$1", [GS]);
  ok((await asUser(GS, () => db.query("select is_gym_staff($1) s", [g1]))).rows[0].s === false, "a suspended staff account loses access to the gym");
  ok((await asUser(GS, () => db.query("select count(*)::int n from gym_orders"))).rows[0].n === 0, "…and its orders");

  // ================= 20261118000000_onsite.sql: trainers at the gym =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261118000000_onsite.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261118000000_onsite.sql"), "utf8")); // safe to run twice
  ok(true, "onsite migration applies (twice)");
  await asService(() => db.query("insert into onsite_profiles (trainer_id, headline, specialties, own_rate, own_trial, id_status, id_files) values ($1, 'โค้ชลดไขมัน', '{ลดไขมัน}', 150000, 50000, 'pending', $2)", [T, [`${T}/id.jpg`]]));
  ok((await asUser(T, () => db.query("select headline, id_status from onsite_profiles"))).rows[0]?.id_status === "pending", "a trainer reads their own onsite profile");
  ok((await asUser(C1, () => db.query("select count(*)::int n from onsite_profiles"))).rows[0].n === 0, "clients don't read it directly");
  await expectError("…and the trainer cannot read the ID file paths", () => asUser(T, () => db.query("select id_files from onsite_profiles")));
  ok((await asUser(T, () => db.query("update onsite_profiles set id_status='verified', admin_rate=1 where trainer_id=$1 returning 1", [T]).catch(() => ({ rows: [] })))).rows.length === 0, "a trainer cannot verify themselves or set the admin's price");
  await expectError("own price and own trial go together", () => asService(() => db.query("update onsite_profiles set own_trial = null where trainer_id=$1", [T])));
  // ID files
  await asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${T}/selfie.jpg`]));
  ok(true, "a trainer uploads their ID photos to their own folder");
  await expectError("…not into someone else's", () => asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${T2}/x.jpg`])));
  await expectError("a client cannot upload ID files", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${C1}/x.jpg`])));
  ok((await asUser(T2, () => db.query("select count(*)::int n from storage.objects where bucket_id='kyc-docs'"))).rows[0].n === 0, "another trainer cannot see them");
  // hours
  await asService(() => db.query("insert into trainer_slots (trainer_id, gym_id, dow, start_min, end_min) values ($1,$2,6,420,720)", [T, g1]));
  ok((await asUser(T, () => db.query("select count(*)::int n from trainer_slots"))).rows[0].n === 1, "the trainer reads their hours");
  ok((await asUser(C1, () => db.query("select count(*)::int n from trainer_slots"))).rows[0].n === 0, "clients read hours through the server");
  await expectError("hours on the half hour", () => asService(() => db.query("insert into trainer_slots (trainer_id, gym_id, dow, start_min, end_min) values ($1,$2,1,425,600)", [T, g1])));
  await expectError("at least an hour", () => asService(() => db.query("insert into trainer_slots (trainer_id, gym_id, dow, start_min, end_min) values ($1,$2,1,420,450)", [T, g1])));
  await expectError("a trainer sets hours through the server only", () => asUser(T, () => db.query("insert into trainer_slots (trainer_id, gym_id, dow, start_min, end_min) values ($1,$2,2,420,600)", [T, g1])));
  // offers
  const off = (await asService(() => db.query("insert into session_offers (trainer_id, gym_id, sessions, client_id, expires_at) values ($1,$2,10,$3, now() + interval '7 days') returning id", [T, g1, C2]))).rows[0].id;
  ok((await asUser(C2, () => db.query("select id from session_offers"))).rows[0]?.id === off, "the client an offer is for sees it");
  ok((await asUser(C1, () => db.query("select count(*)::int n from session_offers"))).rows[0].n === 0, "other clients don't");
  await expectError("packs are 1, 10 or 20 sessions", () => asService(() => db.query("insert into session_offers (trainer_id, gym_id, sessions, expires_at) values ($1,$2,5, now())", [T, g1])));
  // packs (฿8,550 for the trainer + ฿50 × 10 for the gym)
  const mkPack = async (client, sessions, price, venue) => (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,$4,$5,$6,$7,$8,'mock') returning id", [client, T, g1, sessions === 1 ? "trial" : "pack", sessions, price, venue, price + venue * sessions]))).rows[0].id;
  const k1 = await mkPack(C1, 10, 855000, 5000);
  await expectError("the total is the trainer's part + the gym's entry × sessions", () => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,100000,5000,100000,'mock')", [C1, T, g1])));
  ok((await asUser(T, () => db.query("select count(*)::int n from session_packs"))).rows[0].n === 0, "the trainer doesn't see unpaid checkouts");
  await expectError("paid only with fees, holds and expiry", () => asService(() => db.query("update session_packs set status='paid', paid_at=now() where id=$1", [k1])));
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '10 days', fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=current_date + 80 where id=$1", [k1]));
  ok((await asUser(T, () => db.query("select sessions from session_packs where id=$1", [k1]))).rows[0]?.sessions === 10, "the trainer sees their paid packs");
  ok((await asUser(C1, () => db.query("select total_satang from session_packs"))).rows[0]?.total_satang === 905000, "the client sees their pack");
  ok((await asUser(C2, () => db.query("select count(*)::int n from session_packs"))).rows[0].n === 0, "other clients don't");
  await expectError("nobody reads the gateway's raw event", () => asUser(C1, () => db.query("select raw_event from session_packs")));
  ok((await asUser(C1, () => db.query("update session_packs set refunded_sessions = 0, status='paid' where id=$1 returning 1", [k1]).catch(() => ({ rows: [] })))).rows.length === 0, "a client cannot change their pack");
  // booking (the server's atomic step)
  const s1 = (await asService(() => db.query("select book_session($1, now() + interval '2 days', $2) id", [k1, C1]))).rows[0].id;
  ok(!!s1, "the server books a session");
  await expectError("users cannot call book_session directly", () => asUser(C1, () => db.query("select book_session($1, now() + interval '3 days', $2)", [k1, C1])));
  await expectError("no overlapping sessions for the trainer", () => asService(() => db.query("select book_session($1, now() + interval '2 days' + interval '30 minutes', $2)", [k1, C1])));
  const k2 = await mkPack(C2, 1, 45000, 0);
  await asService(() => db.query("update session_packs set status='paid', paid_at=now(), fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=current_date + 29 where id=$1", [k2]));
  await expectError("the trainer's other client can't take the same hour", () => asService(() => db.query("select book_session($1, now() + interval '2 days' + interval '15 minutes', $2)", [k2, C2])));
  await asService(() => db.query("select book_session($1, now() + interval '4 days', $2)", [k2, C2]));
  await expectError("a 1-session pack books once", () => asService(() => db.query("select book_session($1, now() + interval '6 days', $2)", [k2, C2])));
  ok((await asUser(C1, () => db.query("select status from onsite_sessions where id=$1", [s1]))).rows[0]?.status === "booked", "the client sees their session");
  ok((await asUser(T, () => db.query("select count(*)::int n from onsite_sessions"))).rows[0].n === 2, "the trainer sees theirs");
  ok((await asUser(C2, () => db.query("select count(*)::int n from onsite_sessions where id=$1", [s1]))).rows[0].n === 0, "other clients don't see it");
  await asService(() => db.query("update onsite_sessions set checkin_code='CHEK2345', checkin_expires=now() + interval '10 minutes' where id=$1", [s1]));
  await expectError("the client cannot read the check-in code (it must come from the trainer's screen)", () => asUser(C1, () => db.query("select checkin_code from onsite_sessions")));
  await expectError("…nor can the trainer from the browser", () => asUser(T, () => db.query("select checkin_code from onsite_sessions")));
  ok((await asUser(C1, () => db.query("update onsite_sessions set status='done' where id=$1 returning 1", [s1]).catch(() => ({ rows: [] })))).rows.length === 0, "a client cannot check themselves in");
  await expectError("session statuses are checked", () => asService(() => db.query("update onsite_sessions set status='maybe' where id=$1", [s1])));
  // wallets: trainer ฿8,550 − 17% (cleared: paid 10 days ago, hold 5) + ฿450 − 17% (pending); gym ฿500 − 15% cleared
  const tb = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  const tPart = 855000 - Math.round(855000 * 0.17);
  ok(Number(tb.pending) >= 45000 - Math.round(45000 * 0.17), `the trainer's onsite parts reach their balance (available ${tb.available}, pending ${tb.pending})`);
  const gb0 = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  await asService(() => db.query("update session_packs set refunded_sessions = 4 where id=$1", [k1]));
  const tb2 = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  const gb2 = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  const tPart2 = 513000 - Math.round(513000 * 0.17);
  ok(Number(tb.available) - Number(tb2.available) === tPart - tPart2, `refunding 4 unused sessions takes the trainer's part of them back (${Number(tb.available) - Number(tb2.available)} = ${tPart - tPart2})`);
  ok(Number(gb0.available) - Number(gb2.available) === (50000 - 7500) - (30000 - 4500), `…and the gym's entry part of them (${Number(gb0.available) - Number(gb2.available)})`);
  await expectError("not more sessions refunded than the pack has", () => asService(() => db.query("update session_packs set refunded_sessions = 11 where id=$1", [k1])));

  // ================= 20261119000000_mobile_find_notify.sql: training at the client's place, notifications =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261119000000_mobile_find_notify.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261119000000_mobile_find_notify.sql"), "utf8")); // safe to run twice
  ok(true, "mobile/find/notify migration applies (twice)");
  await expectError("mobile service needs a base point, radius and fee", () => asService(() => db.query("update onsite_profiles set mobile_on = true where trainer_id=$1", [T])));
  await asService(() => db.query("update onsite_profiles set mobile_on = true, mobile_lat = 13.78, mobile_lng = 100.54, mobile_radius_km = 5, mobile_fee_satang = 20000, mobile_area = 'อารีย์ สะพานควาย' where trainer_id=$1", [T]));
  await asService(() => db.query("insert into trainer_slots (trainer_id, gym_id, dow, start_min, end_min) values ($1, null, 7, 480, 720)", [T]));
  ok((await asUser(T, () => db.query("select count(*)::int n from trainer_slots where gym_id is null"))).rows[0].n === 1, "hours without a gym = training at clients' places");
  await expectError("a gym offer needs a gym", () => asService(() => db.query("insert into session_offers (trainer_id, gym_id, sessions, mode, expires_at) values ($1, null, 10, 'gym', now())", [T])));
  await asService(() => db.query("insert into session_offers (trainer_id, gym_id, sessions, mode, expires_at) values ($1, null, 10, 'mobile', now() + interval '7 days')", [T]));
  // a mobile pack: ฿8,550 + ฿200 travel × 10 (no gym entry)
  const mobilePack = (extra) => asService(() => db.query(`insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, venue_fee_satang, travel_fee_satang, total_satang, place_label, place_address, place_lat, place_lng, provider) values ($1,$2,null,'mobile','pack',10,855000,0,20000,$3,'คอนโด','คอนโด ซอยอารีย์ 5 ห้อง 1203', 13.779, 100.545,'mock') returning id`, [C2, T, extra]));
  await expectError("the total includes the travel fee × sessions", () => mobilePack(855000));
  const mk2 = (await mobilePack(1055000)).rows[0].id;
  await expectError("a mobile pack needs the client's address and map position", () => asService(() => db.query(`insert into session_packs (client_id, trainer_id, mode, kind, sessions, price_satang, travel_fee_satang, total_satang, provider) values ($1,$2,'mobile','pack',10,855000,20000,1055000,'mock')`, [C2, T])));
  await expectError("a gym pack has no travel fee", () => asService(() => db.query(`insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, travel_fee_satang, total_satang, provider) values ($1,$2,$3,'gym','pack',10,855000,20000,1055000,'mock')`, [C2, T, g1])));
  ok((await asUser(T, () => db.query("select count(*)::int n from session_packs where id=$1", [mk2]))).rows[0].n === 0, "the trainer doesn't see the address before the client pays");
  const before3 = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '10 days', fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=current_date + 80 where id=$1", [mk2]));
  ok((await asUser(T, () => db.query("select place_address from session_packs where id=$1", [mk2]))).rows[0]?.place_address.includes("ซอยอารีย์"), "once paid, the trainer sees where to go");
  const after3 = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  ok(Number(after3.available) - Number(before3.available) === 855000 - Math.round(855000 * 0.17) + 200000, `travel fees reach the trainer in full, with no platform fee (${Number(after3.available) - Number(before3.available)})`);
  ok(!!(await asService(() => db.query("select book_session($1, now() + interval '9 days', $2) id", [mk2, C2]))).rows[0].id, "sessions at the client's place book like gym ones");
  // notifications
  const n1 = (await asService(() => db.query("insert into notifications (user_id, kind, title, link) values ($1,'booked','มีนัดใหม่','/client/onsite') returning id", [C1]))).rows[0].id;
  ok((await asUser(C1, () => db.query("select title from notifications"))).rows[0]?.title === "มีนัดใหม่", "people read their own notifications");
  ok((await asUser(C2, () => db.query("select count(*)::int n from notifications where id=$1", [n1]))).rows[0].n === 0, "…not anyone else's");
  await asUser(C1, () => db.query("update notifications set read_at = now() where id=$1", [n1]));
  ok((await db.query("select read_at from notifications where id=$1", [n1])).rows[0].read_at !== null, "and mark them read");
  await expectError("…but cannot rewrite them", () => asUser(C1, () => db.query("update notifications set title='x' where id=$1", [n1])));
  await expectError("nobody posts notifications from the browser", () => asUser(C1, () => db.query("insert into notifications (user_id, kind, title) values ($1,'x','y')", [C2])));
  await expectError("links stay inside the app", () => asService(() => db.query("insert into notifications (user_id, kind, title, link) values ($1,'x','y','https://evil.example')", [C1])));

  // ================= 20261120000000_reviews_quests.sql: reviews, gym check-in and quests =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261120000000_reviews_quests.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261120000000_reviews_quests.sql"), "utf8")); // safe to run twice
  ok(true, "reviews/quests migration applies (twice)");
  // reviews: only clients who really trained with the trainer
  const review = (client, trainer, rating, body = null) => asService(() => db.query("insert into trainer_reviews (trainer_id, client_id, rating, body) values ($1,$2,$3,$4) returning id", [trainer, client, rating, body]));
  await expectError("a client with only a booked session cannot review yet", () => review(C2, T, 5));
  await asService(() => db.query("update onsite_sessions set status='done', checked_in_at=now() where pack_id=$1", [mk2]));
  const rv2 = (await review(C2, T, 4, "ตรงเวลา อธิบายท่าละเอียด")).rows[0].id;
  ok(!!rv2, "after a session done together, the client reviews the trainer");
  const rv1 = (await review(C1, T, 5, "โปรแกรมออนไลน์ดีมาก")).rows[0].id;
  ok(!!rv1, "an online client paid 7+ days ago may review too");
  await expectError("…but not a trainer they never trained with", () => review(C1, T2, 1));
  await expectError("one review per client per trainer (they edit it instead)", () => review(C1, T, 3));
  await expectError("stars are 1–5", () => asService(() => db.query("update trainer_reviews set rating = 6 where id=$1", [rv1])));
  await expectError("nobody posts a review from the browser", () => asUser(C1, () => db.query("insert into trainer_reviews (trainer_id, client_id, rating) values ($1,$2,5)", [T2, C1])));
  ok((await asUser(C1, () => db.query("select rating from trainer_reviews"))).rows.length === 1, "a client reads their own review");
  ok((await asUser(T, () => db.query("select count(*)::int n from trainer_reviews"))).rows[0].n === 2, "the trainer reads the reviews about them");
  ok((await asUser(T2, () => db.query("select count(*)::int n from trainer_reviews"))).rows[0].n === 0, "other trainers read them through the server only");
  ok((await asUser(T, () => db.query("update trainer_reviews set rating = 5 where id=$1 returning 1", [rv2]).catch(() => ({ rows: [] })))).rows.length === 0, "a trainer cannot change their stars");
  await expectError("…nor who hid a review", () => asUser(T, () => db.query("select hidden_by from trainer_reviews")));
  await asService(() => db.query("update trainer_reviews set reply='ขอบคุณครับ', replied_at=now() where id=$1", [rv2]));
  await expectError("the trainer replies once", () => asService(() => db.query("update trainer_reviews set reply='แก้คำตอบ' where id=$1", [rv2])));
  await expectError("a review keeps its client", () => asService(() => db.query("update trainer_reviews set client_id=$2 where id=$1", [rv2, C1])));
  await expectError("hiding needs a reason", () => asService(() => db.query("update trainer_reviews set hidden_at=now() where id=$1", [rv1])));
  await asService(() => db.query("update trainer_reviews set hidden_at=now(), hidden_by=$2, hide_reason='มีเบอร์โทรส่วนตัว' where id=$1", [rv1, A]));
  ok((await asUser(C1, () => db.query("select hide_reason from trainer_reviews"))).rows[0]?.hide_reason === "มีเบอร์โทรส่วนตัว", "the writer sees why it was hidden");
  // the counter screen's secret
  ok((await db.query("select count(distinct checkin_secret)::int n, min(length(checkin_secret))::int l from gyms")).rows[0].l === 64, "every gym has its own check-in secret");
  await expectError("nobody reads a gym's check-in secret from the browser", () => asUser(GO, () => db.query("select checkin_secret from gyms")));
  // quests
  ok((await asUser(C1, () => db.query("select count(*)::int n from quests"))).rows[0].n === 7, "signed-in users read the 7 starting quests");
  const player = (id, code) => asService(() => db.query("insert into quest_players (client_id, nickname, friend_code) values ($1,'ชายสายเหล็ก',$2)", [id, code]));
  await expectError("friend codes are 6 letters/digits", () => player(C1, "abc"));
  await player(C1, "K7M2QX");
  await player(C2, "P4R8TZ");
  ok((await asUser(C1, () => db.query("select nickname from quest_players"))).rows.length === 1, "a player reads their own settings only");
  await expectError("players change settings through the server", () => asUser(C1, () => db.query("update quest_players set board = true where client_id=$1", [C1])));
  await asService(() => db.query("insert into quest_friends (client_id, friend_id) values ($1,$2),($2,$1)", [C1, C2]));
  ok((await asUser(C2, () => db.query("select count(*)::int n from quest_friends"))).rows[0].n === 2, "buddies see both directions of their pair");
  await expectError("not your own buddy", () => asService(() => db.query("insert into quest_friends (client_id, friend_id) values ($1,$1)", [C1])));
  // check-ins
  const visit = (client, gym, method, status, extra = {}) => asService(() => db.query("insert into gym_visits (client_id, gym_id, day, method, status, distance_m, flag) values ($1,$2,current_date,$3,$4,$5,$6) returning id", [client, gym, method, status, extra.distance ?? null, extra.flag ?? null]));
  await expectError("a location check-in keeps how far from the gym it was", () => visit(C1, g1, "gps", "pending"));
  await expectError("a QR check-in has no distance", () => visit(C1, g1, "qr", "ok", { distance: 20 }));
  const v1 = (await visit(C1, g1, "gps", "pending", { distance: 42 })).rows[0].id;
  await expectError("one check-in per gym per day", () => visit(C1, g1, "qr", "ok"));
  await expectError("a held check-in says why", () => visit(C2, g1, "gps", "flagged", { distance: 10 }));
  await visit(C2, g1, "gps", "flagged", { distance: 10, flag: "ยิม A → ยิม B 7 กม. ใน 3 นาที" });
  ok((await asUser(C1, () => db.query("select distance_m from gym_visits where id=$1", [v1]))).rows[0]?.distance_m === 42, "a client reads their own check-ins");
  ok((await asUser(C1, () => db.query("select count(*)::int n from gym_visits"))).rows[0].n === 1, "…not other people's");
  await expectError("…nor the admin's flag note from the browser", () => asUser(C2, () => db.query("select flag from gym_visits")));
  await expectError("nobody checks in from the browser directly", () => asUser(C1, () => db.query("insert into gym_visits (client_id, gym_id, day, method, status) values ($1,$2,current_date - 1,'qr','ok')", [C1, g1])));
  ok((await asUser(GO, () => db.query("select count(*)::int n from gym_visits"))).rows[0].n === 0, "gym staff don't see who checked in by location");
  // a partner gym's own quest
  await expectError("a gym quest counts check-ins at that gym", () => asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp) values ('gym','ขาประจำ','เช็คอิน 5 ครั้ง','gym_visits',5,'month',30)")));
  await expectError("rewards are handed over at a gym", () => asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp, reward_kind, reward_label) values ('season','ซีซัน','x','checkin_days',5,'month',30,'daypass','บัตรฟรี')")));
  const gq = (await asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp, gym_id, reward_kind, reward_label, active, created_by) values ('gym','ขาประจำฟิตฮับ','เช็คอินที่ฟิตฮับ อารีย์ 5 ครั้งในเดือนนี้','gym_visits',5,'month',30,$1,'daypass','บัตรเข้ายิมฟรี 1 วันที่ฟิตฮับ อารีย์', false, $2) returning id", [g1, GO]))).rows[0].id;
  ok((await asUser(GO, () => db.query("select count(*)::int n from quests where id=$1", [gq]))).rows[0].n === 1, "gym staff see their gym's quest even while it's off");
  ok((await asUser(C1, () => db.query("select count(*)::int n from quests where id=$1", [gq]))).rows[0].n === 0, "clients see only quests that are on");
  // finished quests and rewards
  const claim = (period) => asService(() => db.query("insert into quest_claims (client_id, quest_id, period, xp, reward_kind, reward_label, reward_gym_id, reward_code, reward_status, reward_expires) values ($1,$2,$3,30,'daypass','บัตรเข้ายิมฟรี 1 วัน',$4,$5,'ready', current_date + 60) returning id", [C1, gq, period, g1, period === "2026-11" ? "NT7K2Q" : "NT7K2R"]));
  const qc = (await claim("2026-11")).rows[0].id;
  await expectError("a quest is claimed once per period", () => claim("2026-11"));
  await expectError("periods are once, a month or a week's Monday", () => claim("Nov"));
  ok((await asUser(GO, () => db.query("select reward_code from quest_claims"))).rows[0]?.reward_code === "NT7K2Q", "the gym's staff see rewards to hand over at their counter");
  ok((await asUser(C2, () => db.query("select count(*)::int n from quest_claims"))).rows[0].n === 0, "other clients don't");
  await expectError("a reward code is a fixed 6 characters", () => asService(() => db.query("insert into quest_claims (client_id, quest_id, period, xp, reward_kind, reward_label, reward_gym_id, reward_code, reward_status, reward_expires) values ($1,$2,'once',30,'daypass','x1',$3,'abc','ready', current_date)", [C2, gq, g1])));
  await expectError("used needs the time it was used", () => asService(() => db.query("update quest_claims set reward_status='used' where id=$1", [qc])));
  await asService(() => db.query("update quest_claims set reward_status='used', used_at=now(), used_by=$2 where id=$1", [qc, GS]));
  await expectError("a used reward stays used", () => asService(() => db.query("update quest_claims set reward_status='ready', used_at=null where id=$1", [qc])));
  await expectError("a finished quest keeps its XP", () => asService(() => db.query("update quest_claims set xp = 500 where id=$1", [qc])));
  await expectError("a quest someone finished can't be deleted (switch it off)", () => asService(() => db.query("delete from quests where id=$1", [gq])));
  await expectError("clients cannot mark rewards used", () => asUser(C1, () => db.query("update quest_claims set reward_status='used', used_at=now() where id=$1", [qc])));

  // ================= 20261121000000_marketing.sql: fitness tests, campaigns, partner codes, ads =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261121000000_marketing.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261121000000_marketing.sql"), "utf8")); // safe to run twice
  ok(true, "marketing migration applies (twice)");
  // fitness tests
  const mkTest = (client, trainer, day, extra = "pushup") => asService(() => db.query(`insert into fitness_tests (client_id, trainer_id, day, ${extra}, sys, dia) values ($1,$2,$3,20,128,82) returning id`, [client, trainer, day]));
  await mkTest(C1, T, "2026-10-01");
  ok(true, "a trainer with a paid pack records the client's fitness test");
  await expectError("…a trainer without one cannot", () => mkTest(C1, T2, "2026-10-02"));
  await expectError("one test day per client per day", () => mkTest(C1, T, "2026-10-01", "plank"));
  await expectError("an empty test isn't saved", () => asService(() => db.query("insert into fitness_tests (client_id, trainer_id, day) values ($1,$2,'2026-10-03')", [C1, T])));
  await expectError("plausible values only", () => asService(() => db.query("insert into fitness_tests (client_id, trainer_id, day, pushup) values ($1,$2,'2026-10-04', 900)", [C1, T])));
  ok((await asUser(C1, () => db.query("select sys from fitness_tests"))).rows[0]?.sys === 128, "the client reads their own results");
  ok((await asUser(T, () => db.query("select count(*)::int n from fitness_tests"))).rows[0].n === 1, "the trainer who recorded them reads them");
  ok((await asUser(T2, () => db.query("select count(*)::int n from fitness_tests"))).rows[0].n === 0, "other trainers don't");
  ok((await asUser(C2, () => db.query("select count(*)::int n from fitness_tests"))).rows[0].n === 0, "other clients don't");
  await expectError("nobody writes test results from the browser", () => asUser(T, () => db.query("insert into fitness_tests (client_id, trainer_id, day, pushup) values ($1,$2,'2026-10-05',10)", [C1, T])));
  // partners and codes
  const pr1 = (await asService(() => db.query("insert into promo_partners (name, kind, color) values ('ไฮโดรเฟรช (ตัวอย่าง)', 'brand', '#0369a1') returning id"))).rows[0].id;
  const mkVoucher = (q, args) => asService(() => db.query(q, args));
  const vApp = (await mkVoucher("insert into vouchers (partner_id, kind, value, max_off, min_spend, use_at, applies_to, detail, quota, starts_on, ends_on) values ($1,'pct',10,3000,10000,'app','{day}','บัตรเข้ายิมรายวันในแอป',2,current_date - 1,current_date + 9) returning id", [pr1])).rows[0].id;
  const vShop = (await mkVoucher("insert into vouchers (partner_id, kind, value, use_at, code, detail, quota, starts_on, ends_on) values ($1,'amount',2000,'partner','HYDRO20','เครื่องดื่มเกลือแร่ ร้านที่ร่วมรายการ',100,current_date - 1,current_date + 9) returning id", [pr1])).rows[0].id;
  await expectError("an in-app code says what it applies to", () => mkVoucher("insert into vouchers (partner_id, kind, value, use_at, detail, quota, starts_on, ends_on) values ($1,'pct',10,'app','x1',1,current_date,current_date)", [pr1]));
  await expectError("a shop code has a code", () => mkVoucher("insert into vouchers (partner_id, kind, value, use_at, detail, quota, starts_on, ends_on) values ($1,'amount',2000,'partner','x1',1,current_date,current_date)", [pr1]));
  await expectError("a percentage is 1–90", () => mkVoucher("insert into vouchers (partner_id, kind, value, use_at, applies_to, detail, quota, starts_on, ends_on) values ($1,'pct',95,'app','{day}','x1',1,current_date,current_date)", [pr1]));
  ok((await asUser(C1, () => db.query("select count(*)::int n from vouchers"))).rows[0].n === 2, "signed-in users see the codes on offer");
  await expectError("…but not the shop code before collecting it", () => asUser(C1, () => db.query("select code from vouchers")));
  const collect = (v, c) => asService(() => db.query("select claim_voucher($1,$2) id", [v, c]));
  const vc1 = (await collect(vApp, C1)).rows[0].id;
  ok((await collect(vApp, C1)).rows[0].id === vc1, "collecting twice gives the same code back");
  await collect(vApp, C2);
  await expectError("never past the quota", () => collect(vApp, C3));
  await expectError("clients collect through the server", () => asUser(C1, () => db.query("select claim_voucher($1,$2)", [vShop, C1])));
  ok((await asUser(C1, () => db.query("select count(*)::int n from voucher_claims"))).rows[0].n === 1, "a client reads their own collected codes");
  await asService(() => db.query("update vouchers set active = false where id=$1", [vShop]));
  await expectError("a code switched off can't be collected", () => collect(vShop, C1));
  // campaigns
  const camp1 = (await asService(() => db.query("insert into campaigns (title, starts_on, ends_on, min_pct, max_pct, covers, festival, platform_pct) values ('ฟิตทั้งเมือง', current_date - 1, current_date + 9, 10, 30, '{day,member,pack}', true, 10) returning id"))).rows[0].id;
  await expectError("the platform's share is never more than the smallest discount", () => asService(() => db.query("insert into campaigns (title, starts_on, ends_on, min_pct, max_pct, covers, festival, platform_pct) values ('x1', current_date, current_date, 5, 30, '{pack}', true, 10)")));
  await expectError("only festivals carry a platform share", () => asService(() => db.query("insert into campaigns (title, starts_on, ends_on, min_pct, max_pct, covers, platform_pct) values ('x1', current_date, current_date, 10, 30, '{pack}', 5)")));
  await asService(() => db.query("insert into campaign_joins (campaign_id, gym_id, pct) values ($1,$2,20)", [camp1, g1]));
  await asService(() => db.query("insert into campaign_joins (campaign_id, trainer_id, pct) values ($1,$2,15)", [camp1, T]));
  await expectError("a discount inside the campaign's range", () => asService(() => db.query("insert into campaign_joins (campaign_id, trainer_id, pct) values ($1,$2,40)", [camp1, T2])));
  await expectError("one join per seller", () => asService(() => db.query("insert into campaign_joins (campaign_id, trainer_id, pct) values ($1,$2,20)", [camp1, T])));
  ok((await asUser(T, () => db.query("select pct from campaign_joins"))).rows[0]?.pct === 15, "a trainer reads their own join");
  ok((await asUser(GO, () => db.query("select pct from campaign_joins"))).rows[0]?.pct === 20, "the gym's owner reads the gym's");
  ok((await asUser(C1, () => db.query("select count(*)::int n from campaign_joins"))).rows[0].n === 0, "clients see prices, not the join rows");
  // a gym sale with a campaign discount (฿150 → ฿120), festival subsidy ฿15 and a partner code ฿10: the gym's part is ฿145 less 15%
  const mgb1 = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  await asService(() => db.query(`insert into gym_orders (gym_id, buyer_id, kind, name, price_satang, list_satang, discount_pct, campaign_id, subsidy_satang, voucher_claim_id, voucher_off_satang, days, entries_total, provider, code, status, paid_at, fee_pct, hold_days, starts_on, ends_on)
    values ($1,$2,'day','บัตรรายวัน',11000,15000,20,$3,1500,$4,1000,30,1,'mock','DAYV2345','paid', now() - interval '10 days', 15, 3, current_date, current_date + 29)`, [g1, C1, camp1, vc1]));
  const mgb2 = (await asService(() => db.query("select * from gym_balance($1)", [g1]))).rows[0];
  ok(Number(mgb2.available) - Number(mgb1.available) === 13500 - Math.round(13500 * 0.15), `the gym gets what the client paid + subsidy + the partner's code, less the fee (${Number(mgb2.available) - Number(mgb1.available)})`);
  // a trainer pack with a campaign: the trainer's part counts the subsidy too
  const mtb1 = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  const kc1 = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, list_satang, discount_pct, campaign_id, subsidy_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,765000,900000,15,$4,90000,0,765000,'mock') returning id", [C2, T, g1, camp1]))).rows[0].id;
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '10 days', fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=current_date + 80 where id=$1", [kc1]));
  const mtb2 = (await asService(() => db.query("select * from trainer_balance($1)", [T]))).rows[0];
  ok(Number(mtb2.available) - Number(mtb1.available) === 855000 - Math.round(855000 * 0.17), `a festival pack pays the trainer the client's price + the platform's share (${Number(mtb2.available) - Number(mtb1.available)})`);
  // ads
  const mkAd = (extra = "") => asService(() => db.query(`insert into ads (trainer_id, placement, headline, cta, daily_satang, days, amount_satang${extra ? ", " + extra.split("=")[0] : ""}) values ($1,'home','มือใหม่เริ่มกับโค้ชแม็กซ์','ดูโปรไฟล์',10000,7,70000${extra ? ", " + extra.split("=")[1] : ""}) returning id`, [T]));
  const ad1 = (await mkAd()).rows[0].id;
  await expectError("the amount is the daily budget × days", () => asService(() => db.query("insert into ads (trainer_id, placement, headline, cta, daily_satang, days, amount_satang) values ($1,'home','หัวข้อโฆษณา','จองเลย',10000,7,1)", [T])));
  await expectError("at least ฿50 a day", () => asService(() => db.query("insert into ads (trainer_id, placement, headline, cta, daily_satang, days, amount_satang) values ($1,'home','หัวข้อโฆษณา','จองเลย',1000,7,7000)", [T])));
  await expectError("running means paid", () => asService(() => db.query("update ads set status='active' where id=$1", [ad1])));
  await expectError("approved means reviewed", () => asService(() => db.query("update ads set status='approved' where id=$1", [ad1])));
  await asService(() => db.query("update ads set status='approved', reviewed_at=now(), reviewed_by=$2 where id=$1", [ad1, A]));
  await expectError("a paid ad runs exactly its days", () => asService(() => db.query("update ads set status='active', paid_at=now(), starts_on=current_date, ends_on=current_date + 30 where id=$1", [ad1])));
  await asService(() => db.query("update ads set status='active', paid_at=now(), starts_on=current_date, ends_on=current_date + 6 where id=$1", [ad1]));
  ok((await asUser(T, () => db.query("select status from ads"))).rows[0]?.status === "active", "the owner reads their ad");
  ok((await asUser(T2, () => db.query("select count(*)::int n from ads"))).rows[0].n === 0, "others don't");
  await expectError("…nor the gateway's raw event", () => asUser(T, () => db.query("select raw_event from ads")));
  await expectError("owners change ads through the server", () => asUser(T, () => db.query("update ads set status='active' where id=$1", [ad1])));
  await asService(() => db.query("select ad_count($1, false), ad_count($1, false), ad_count($1, true)", [ad1]));
  const adst = (await db.query("select views, clicks from ad_stats where ad_id=$1", [ad1])).rows[0];
  ok(adst.views === 2 && adst.clicks === 1, "views and clicks add up per day");
  await expectError("nobody counts views from the browser", () => asUser(C1, () => db.query("select ad_count($1, true)", [ad1])));
  // quests: the retest quest and a sponsor quest
  ok((await asUser(C1, () => db.query("select count(*)::int n from quests where code='stronger'"))).rows[0].n === 1, "the retest quest is there");
  await expectError("a sponsor quest names its sponsor", () => asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp) values ('sponsor','5 วัน','ฝึก 5 วัน','week_days',5,'week',40)")));
  await asService(() => db.query("update vouchers set active = true where id=$1", [vShop]));
  await asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp, partner_id, reward_voucher_id) values ('sponsor','5 วันใน 1 สัปดาห์','ฝึก 5 วันในสัปดาห์นี้','week_days',5,'week',40,$1,$2)", [pr1, vShop]));
  ok(true, "a sponsor quest gives the partner's code");
  await expectError("only sponsor quests give a partner's code", () => asService(() => db.query("insert into quests (kind, title, description, metric, target, period, xp, reward_voucher_id) values ('season','x1','x1','checkin_days',5,'month',40,$1)", [vShop])));
  // promo pictures and ad choices
  await asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('promo', 'campaigns/banner.jpg')"));
  ok(true, "the admin uploads a campaign banner");
  await expectError("…a trainer cannot", () => asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('promo', 'campaigns/x.jpg')")));
  await expectError("…nor outside the promo folders", () => asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('promo', 'other/x.jpg')")));
  await asService(() => db.query("insert into ad_prefs (client_id, use_goal) values ($1, false)", [C1]));
  ok((await asUser(C1, () => db.query("select use_goal from ad_prefs"))).rows[0]?.use_goal === false, "a client reads their ad choice");
  await expectError("…and changes it through the server", () => asUser(C1, () => db.query("update ad_prefs set use_goal = true where client_id=$1", [C1])));

  // ================= 20261122000000_cases.sql: case files and moving clients =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261122000000_cases.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261122000000_cases.sql"), "utf8")); // safe to run twice
  ok(true, "cases migration applies (twice)");
  const case1 = (await asService(() => db.query("insert into trainer_cases (trainer_id, category, summary, opened_by) values ($1,'off_app','ลูกค้าแจ้งว่าชวนโอนเงินนอกแอป',$2) returning id", [T, A]))).rows[0].id;
  await asService(() => db.query("insert into case_notes (case_id, author_id, kind, body) values ($1,$2,'evidence','แคปแชทจากลูกค้า 2 คน')", [case1, A]));
  ok((await asService(() => db.query("select count(*)::int n from case_notes where case_id=$1", [case1]))).rows[0].n === 1, "the admin's server writes the timeline");
  await expectError("nobody reads case files from the browser (not even the trainer)", () => asUser(T, () => db.query("select * from trainer_cases")));
  await expectError("…nor an admin's browser session", () => asUser(A, () => db.query("select * from case_notes")));
  await expectError("a note can't be edited", () => asService(() => db.query("update case_notes set body='แก้แล้ว' where case_id=$1", [case1])));
  await expectError("…or deleted", () => asService(() => db.query("delete from case_notes where case_id=$1", [case1])));
  await expectError("a case can't be deleted", () => asService(() => db.query("delete from trainer_cases where id=$1", [case1])));
  await expectError("a case keeps its summary", () => asService(() => db.query("update trainer_cases set summary='เรื่องอื่นทั้งหมด' where id=$1", [case1])));
  await expectError("closing needs an outcome", () => asService(() => db.query("update trainer_cases set status='closed', closed_at=now() where id=$1", [case1])));
  await asService(() => db.query("update trainer_cases set status='closed', closed_at=now(), outcome='warning', closed_by=$2 where id=$1", [case1, A]));
  await expectError("a closed case stays closed", () => asService(() => db.query("update trainer_cases set status='open', closed_at=null where id=$1", [case1])));
  // moving clients
  const relOf = (c) => db.query("select trainer_id from coaching_relationships where client_id=$1 and status='active'", [c]).then((r) => r.rows.map((x) => x.trainer_id));
  const mine = (await db.query("select client_id from coaching_relationships where trainer_id=$1 and status='active'", [T])).rows.map((r) => r.client_id);
  const t2was = (await db.query("select approved_at, suspended_at from profiles where id=$1", [T2])).rows[0];
  await db.query("update profiles set approved_at = coalesce(approved_at, now()), suspended_at = null where id=$1", [T2]);
  const moved = (await asService(() => db.query("select admin_move_clients($1,$2,$3::uuid[]) n", [T, T2, [...mine, C3]]))).rows[0].n;
  ok(mine.length > 0 && moved === mine.length, `the old trainer's active clients move, others are skipped (${moved})`);
  ok((await relOf(mine[0])).join() === T2, "…to the new trainer, one active coach each");
  ok((await db.query("select count(*)::int n from coaching_relationships where client_id=$1 and trainer_id=$2 and status='ended'", [mine[0], T])).rows[0].n === 1, "…and the old relationship is kept as history");
  await expectError("not to a client or an unapproved account", () => asService(() => db.query("select admin_move_clients($1,$2,$3::uuid[])", [T2, C1, mine])));
  await expectError("not to the same trainer", () => asService(() => db.query("select admin_move_clients($1,$1,$2::uuid[])", [T2, mine])));
  await expectError("nobody moves clients from the browser", () => asUser(A, () => db.query("select admin_move_clients($1,$2,$3::uuid[])", [T2, T, mine])));
  await asService(() => db.query("select admin_move_clients($1,$2,$3::uuid[])", [T2, T, mine]));
  await db.query("update profiles set approved_at=$2, suspended_at=$3 where id=$1", [T2, t2was.approved_at, t2was.suspended_at]);

  // ================= 20261123000000_hardening.sql: signed-out visitors and stray grants =================
  const seenBefore = (await asUser(C1, () => db.query("select count(*)::int n from profiles"))).rows[0].n;
  await db.query(fs.readFileSync(path.join(root, "migrations/20261123000000_hardening.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261123000000_hardening.sql"), "utf8")); // safe to run twice
  ok(true, "hardening migration applies (twice)");
  ok((await anonRead("select count(*)::int n from packages")).rows[0].n > 0, "visitors still read the active packages (pricing page)");
  ok((await anonRead("select enabled from feature_switches where key='athlete'")).rows.length === 1, "…and the switches");
  await expectError("visitors can't touch profiles at all now", () => anonRead("select id from profiles"));
  await expectError("…or health logs", () => anonRead("select id from body_logs"));
  await expectError("…or call a money function", () => anonRead("select * from my_balance()"));
  await expectError("…or a helper that asks about relationships", () => anonRead(`select public.is_trainer_of('${C1}')`));
  ok((await anonRead("select public.feature_on('athlete') a")).rows[0].a === true, "feature_on stays open to visitors");
  ok((await asUser(C1, () => db.query("select count(*)::int n from profiles"))).rows[0].n === seenBefore, "signed-in users see exactly what they saw seenBefore");
  ok((await asUser(T, () => db.query("select public.is_trainer_of($1) a", [C1]))).rows[0].a === true, "…and keep their helper functions");
  ok((await asUser(T, () => db.query("select * from my_balance()"))).rows.length === 1, "…and their money functions");
  await expectError("nobody signed in can truncate a table (TRUNCATE skips row level security)", () => asUser(T, () => db.query("truncate public.messages")));

  // ================= 20261124000000_rate_limits.sql: the app's own attempt limits =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261124000000_rate_limits.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261124000000_rate_limits.sql"), "utf8")); // safe to run twice
  ok(true, "rate limits migration applies (twice)");
  const hit = async (b, limit = 3, secs = 600) => (await asService(() => db.query("select public.rate_hit($1,$2,$3) ok", [b, limit, secs]))).rows[0].ok;
  const tries = [];
  for (let i = 0; i < 4; i++) tries.push(await hit("signin_email:abc123"));
  ok(tries.join() === "true,true,true,false", `the 4th try in the window is refused (${tries.join()})`);
  ok((await hit("signin_email:other")) === true, "…other buckets are separate");
  ok((await db.query("select hits from rate_limits where bucket='signin_email:abc123'")).rows[0].hits === 4, "…every try is counted");
  await db.query("update rate_limits set window_start = window_start - interval '11 minutes' where bucket='signin_email:abc123'");
  ok((await hit("signin_email:abc123")) === true, "a new window starts fresh");
  await db.query("update rate_limits set window_start = now() - interval '2 days' where bucket='signin_email:other'");
  for (let i = 0; i < 3000 && (await db.query("select 1 from rate_limits where bucket='signin_email:other'")).rows.length; i++) await hit("tidy:x", 100000);
  ok((await db.query("select count(*)::int n from rate_limits where bucket='signin_email:other'")).rows[0].n === 0, "rows older than a day are tidied away as it goes");
  await expectError("a bucket name must be sensible", () => asService(() => db.query("select public.rate_hit('', 3, 60)")));
  await expectError("…and so must the window", () => asService(() => db.query("select public.rate_hit('x:y', 3, 0)")));
  await expectError("nobody calls it from the browser", () => asUser(C1, () => db.query("select public.rate_hit('signin_email:abc123', 1000, 600)")));
  await expectError("…or reads the table", () => asUser(A, () => db.query("select * from rate_limits")));
  await expectError("…or resets it while signed out", () => anonRead("delete from rate_limits"));

  // ================= 20261125000000_ad_admin.sql: the team pauses, edits and explains =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261125000000_ad_admin.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261125000000_ad_admin.sql"), "utf8")); // safe to run twice
  ok(true, "ad admin migration applies (twice)");
  const heldAd = (await asService(() => db.query("insert into ads (trainer_id, placement, headline, cta, daily_satang, days, amount_satang, status, paid_at, starts_on, ends_on) values ($1,'home','มาลุยกันเลย','ดูโปรไฟล์',50000,7,350000,'active',now(),current_date,current_date+6) returning id", [T]))).rows[0].id;
  await expectError("held means paused (a running ad can't be held)", () => asService(() => db.query("update ads set held = true where id=$1", [heldAd])));
  await expectError("…and needs its reason", () => asService(() => db.query("update ads set status='paused', held = true where id=$1", [heldAd])));
  await asService(() => db.query("update ads set status='paused', held=true, hold_note='ใช้รูปที่ไม่ได้รับอนุญาต', note='เปลี่ยนหัวข้อให้ตรงบริการ', note_at=now(), edited_at=now() where id=$1", [heldAd]));
  const ownerView = (await asUser(T, () => db.query("select held, hold_note, note, note_at is not null as dated, edited_at is not null as edited from ads where id=$1", [heldAd]))).rows[0];
  ok(ownerView?.held === true && ownerView.hold_note === "ใช้รูปที่ไม่ได้รับอนุญาต" && ownerView.note === "เปลี่ยนหัวข้อให้ตรงบริการ" && ownerView.dated && ownerView.edited, "the owner sees the team's hold, its reason and when, and that it was edited");
  await expectError("the owner can't lift the team's hold from the browser", () => asUser(T, () => db.query("update ads set held=false, status='active' where id=$1", [heldAd])));
  ok((await asUser(T2, () => db.query("select count(*)::int n from ads where id=$1", [heldAd]))).rows[0].n === 0, "another trainer doesn't see it");
  await db.query("delete from ads where id=$1", [heldAd]);

  // ================= 20261126000000_health_checks.sql: PAR-Q+ kept, checked before sessions =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261126000000_health_checks.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261126000000_health_checks.sql"), "utf8")); // safe to run twice
  ok(true, "health checks migration applies (twice)");
  await asService(() => db.query("insert into health_checks (client_id, kind, by_role, by_id, changes) values ($1,'confirm','trainer',$2,'{}'), ($1,'update','client',$1,'{\"อาการบาดเจ็บใหม่: เข่า\"}')", [C1, T]));
  ok((await asUser(C1, () => db.query("select count(*)::int n from health_checks where client_id=$1", [C1]))).rows[0].n === 2, "the client reads their own health history");
  ok((await asUser(T, () => db.query("select count(*)::int n from health_checks where client_id=$1", [C1]))).rows[0].n === 2, "…and so does their coach");
  ok((await asUser(T2, () => db.query("select count(*)::int n from health_checks where client_id=$1", [C1]))).rows[0].n === 0, "another trainer doesn't (a gym trainer sees it only through the server, with a pack)");
  await expectError("visitors can't read it", () => anonRead("select * from health_checks"));
  await expectError("nobody writes it from the browser", () => asUser(T, () => db.query("insert into health_checks (client_id, kind, by_role, by_id) values ($1,'confirm','trainer',$2)", [C1, T])));
  await expectError("…not even the client", () => asUser(C1, () => db.query("insert into health_checks (client_id, kind, by_role, by_id) values ($1,'confirm','client',$1)", [C1])));
  await expectError("the history can't be edited", () => asService(() => db.query("update health_checks set changes='{}' where client_id=$1", [C1])));
  await expectError("…or deleted", () => asService(() => db.query("delete from health_checks where client_id=$1", [C1])));
  await expectError("the client can't mark their own answers as checked from the browser (the server does, when they save or confirm)", () => asUser(C1, () => db.query("update client_intakes set health_confirmed_at=now() where client_id=$1", [C1])));
  await expectError("…or clear a coach's request without updating", () => asUser(C1, () => db.query("update client_intakes set health_ask_at=null where client_id=$1", [C1])));
  await db.query("delete from health_checks where client_id=$1", [C1]);

  // ================= 20261127000000_exercise_library.sql: the shared exercise library =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261127000000_exercise_library.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261127000000_exercise_library.sql"), "utf8")); // safe to run twice
  const builtinCount = (await db.query("select count(*)::int n from exercise_library where status='builtin'")).rows[0].n;
  ok(builtinCount === 47, `the built-in list is in the library once (${builtinCount})`);
  ok((await db.query("select public.exercise_key($1) k", ["Farmer's Carry"])).rows[0].k === "farmerscarry" && (await db.query("select public.exercise_key($1) k", ["สควอท ค้าง (Wall Sit)"])).rows[0].k === "สควอทค้างwallsit", "the key ignores case, spaces and punctuation (same as the app)");
  const addAs = async (who, names) => (await asUser(who, () => db.query("select public.add_exercises($1) n", [names]))).rows[0].n;
  ok((await addAs(T, ["Landmine Press", "landmine  press", "Lat Pull-Down", "Sled Push"])) === 2, "a trainer's save adds only the really new names");
  ok((await db.query("select uses from exercise_library where key='latpulldown'")).rows[0].uses === 1, "…and counts a use of a known one");
  ok((await addAs(T, ["ทักไลน์ @coach", "https://x.co", "โทร 0812345678", "x"])) === 0, "no links, handles, phone numbers or one-letter names");
  ok((await asUser(T2, () => db.query("select count(*)::int n from exercise_library where key='landminepress'"))).rows[0].n === 1, "another trainer can pick it next time");
  ok((await asUser(C1, () => db.query("select count(*)::int n from exercise_library where key='landminepress'"))).rows[0].n === 1, "…and a client sees it when sending a form check");
  await expectError("a client can't add names", () => addAs(C1, ["Client Move"]));
  await expectError("visitors can't read the library", () => anonRead("select * from exercise_library"));
  await expectError("nobody writes the table directly", () => asUser(T, () => db.query("insert into exercise_library (name, key) values ('Wall Ball','wallball')")));
  await expectError("…or renames from the browser", () => asUser(T, () => db.query("update exercise_library set name='x' where key='landminepress'")));
  const sled = (await db.query("select id from exercise_library where key='sledpush'")).rows[0].id;
  const landmine = (await db.query("select id from exercise_library where key='landminepress'")).rows[0].id;
  await asService(() => db.query("update exercise_library set status='hidden', merged_into=$2 where id=$1", [sled, landmine]));
  ok((await asUser(T2, () => db.query("select count(*)::int n from exercise_library where key='sledpush'"))).rows[0].n === 1, "a merged name stays readable (it leads to the kept one)");
  await asService(() => db.query("update exercise_library set merged_into=null where id=$1", [sled]));
  ok((await asUser(T2, () => db.query("select count(*)::int n from exercise_library where key='sledpush'"))).rows[0].n === 0, "a hidden name isn't");
  await asService(() => db.query("insert into exercise_library (name, key, status, added_by) select 'Move ' || g, 'move' || g, 'new', $1 from generate_series(1, 98) g", [T]));
  ok((await addAs(T, ["Cap Test One", "Cap Test Two"])) === 0, "a trainer adds at most 100 new names a day");
  await db.query("delete from exercise_library where status <> 'builtin'");
  await db.query("update exercise_library set uses = 0");

  // ================= 20261128000000_one_home.sql: one home for online and onsite clients =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261128000000_one_home.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261128000000_one_home.sql"), "utf8")); // safe to run twice
  ok(true, "one-home migration applies (twice)");
  const TG = await mk("gymcoach@x.com", { role: "trainer", full_name: "Gym Coach" });
  const TX = await mk("othercoach@x.com", { role: "trainer", full_name: "Other Coach" });
  await db.query("update profiles set approved_at = now() where id = any($1)", [[TG, TX]]);
  const CG = await mk("gymonly@x.com", { role: "client", full_name: "Gym Only" });
  const CB = await mk("both@x.com", { role: "client", full_name: "Both Ways", invite_code: code.toLowerCase() }); // online with T
  const packFor = async (client, trainer, expires = "current_date + 60") => {
    const id = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,855000,0,855000,'mock') returning id", [client, trainer, g1]))).rows[0].id;
    await asService(() => db.query(`update session_packs set status='paid', paid_at=now(), fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=${expires} where id=$1`, [id]));
    return id;
  };
  const kG = await packFor(CG, TG);
  await packFor(CB, TG);
  const onlinePkg = (await db.query("select id from packages where tier <> 'athlete' order by price_satang limit 1")).rows[0].id;
  const subB = (await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '3 days', now() + interval '27 days') returning id", [CB, onlinePkg])).rows[0].id;
  const can = async (who, client) => (await asUser(who, () => db.query("select public.can_plan_meals($1) v", [client]))).rows[0].v;
  ok(await can(TG, CG), "a trainer at the gym plans the meals of a client who trains only with them");
  ok(!(await can(TX, CG)) && !(await can(T, CG)), "…nobody else does");
  ok(!(await can(TG, CB)) && (await can(T, CB)), "a client with an online package: the online coach plans, the gym trainer doesn't");
  await expectError("signed-in users can't ask about other clients' online coaching", () => asUser(TG, () => db.query("select public.has_online_coach($1)", [CB])));
  const mpG = { client_id: CG, title: "Gym cut", period: "daily", start_date: "2026-11-16", end_date: "2026-11-16", target_calories: 1900, target_protein_g: 150, target_carbs_g: 180, target_fat_g: 60,
    days: [{ date: "2026-11-16", meals: [{ slot: "lunch", name: "กะเพราไก่ ข้าวกล้อง", calories: 520, protein_g: 40, carbs_g: 55, fat_g: 14 }] }] };
  ok(!!(await asUser(TG, () => db.query("select create_meal_plan($1) id", [mpG]))).rows[0].id, "…and writes it with the same RPC");
  ok((await asUser(CG, () => db.query("select count(*)::int n from meals"))).rows[0].n === 1, "the client sees the menu");
  await expectError("the gym trainer can't write a plan while the online coach does", () => asUser(TG, () => db.query("select create_meal_plan($1) id", [{ ...mpG, client_id: CB }])));
  const mpB = { ...mpG, client_id: CB, title: "Online plan" };
  await asUser(T, () => db.query("select create_meal_plan($1) id", [mpB]));
  ok((await asUser(TG, () => db.query("select count(*)::int n from meal_plans where client_id=$1", [CB]))).rows[0].n === 1, "…but reads the online coach's plan");
  ok((await asUser(TG, () => db.query("update meal_plans set title='x' where client_id=$1 returning 1", [CB]))).rows.length === 0, "…and can't change it");
  ok((await asUser(TX, () => db.query("select count(*)::int n from meal_plans where client_id = any($1)", [[CG, CB]]))).rows[0].n === 0, "a trainer without a pack reads no plans");
  // meal photos go to whoever plans
  await asUser(CG, () => db.query("insert into meal_logs (client_id, log_date, photo_path) values ($1, current_date, $2)", [CG, `${CG}/m1.jpg`]));
  await asUser(CB, () => db.query("insert into meal_logs (client_id, log_date, photo_path) values ($1, current_date, $2)", [CB, `${CB}/m1.jpg`]));
  ok((await asUser(TG, () => db.query("update meal_logs set trainer_feedback='โปรตีนดี', feedback_at=now() where client_id=$1 returning 1", [CG]))).rows.length === 1, "the gym trainer who plans comments on meal photos");
  ok((await asUser(TG, () => db.query("select count(*)::int n from meal_logs where client_id=$1", [CB]))).rows[0].n === 0, "…photos of a client planned online go to the online coach");
  ok((await asUser(T, () => db.query("select count(*)::int n from meal_logs where client_id=$1", [CB]))).rows[0].n === 1, "…who still sees them");
  // the online package ends: the gym trainer takes over the meals (the coach still may, as before)
  await db.query("update subscriptions set current_period_end = now() - interval '1 minute' where id=$1", [subB]);
  ok((await can(TG, CB)) && (await can(T, CB)), "online package ended: the gym trainer may plan the meals");
  // the pack ends: no more access
  await asService(() => db.query("update session_packs set expires_on = current_date - 1 where id=$1", [kG]));
  ok(!(await can(TG, CG)) && (await asUser(TG, () => db.query("select count(*)::int n from meal_plans where client_id=$1", [CG]))).rows[0].n === 0, "an expired pack gives no access");
  await asService(() => db.query("update session_packs set expires_on = current_date + 60 where id=$1", [kG]));
  await db.query("update profiles set suspended_at = now() where id=$1", [TG]);
  ok(!(await can(TG, CG)), "a suspended trainer has none either");
  await db.query("update profiles set suspended_at = null where id=$1", [TG]);
  // supplements: one list for both sides, written by whoever writes the meal plan (OTC only, as before)
  const suppAs = (who, client, name = "Whey Protein", dose = "1 สกู๊ป (30 g)") => asUser(who, () => db.query("insert into supplements (trainer_id, client_id, name, dose, timing, days) values ($1,$2,$3,$4,'post','training') returning id", [who, client, name, dose]));
  await asService(() => db.query("update session_packs set expires_on = current_date + 60 where trainer_id=$1", [TG]));
  ok((await suppAs(TG, CG)).rows.length === 1, "the gym trainer who plans the meals recommends supplements too");
  await expectError("…over-the-counter only", () => suppAs(TG, CG, "Testosterone Enanthate", "250 mg"));
  await expectError("…not for a client another trainer looks after", () => suppAs(TX, CG));
  await db.query("update subscriptions set current_period_end = now() + interval '20 days' where id=$1", [subB]);
  await expectError("…nor while the online coach writes the list", () => suppAs(TG, CB));
  await suppAs(T, CB, "Creatine Monohydrate", "5 g");
  ok((await asUser(TG, () => db.query("select count(*)::int n from supplements where client_id=$1", [CB]))).rows[0].n === 1, "both sides see the same list");
  ok((await asUser(TG, () => db.query("update supplements set dose='10 g' where client_id=$1 returning 1", [CB]))).rows.length === 0, "…the gym trainer can't change the online coach's");
  const sB = (await db.query("select id from supplements where client_id=$1", [CB])).rows[0].id;
  await asUser(CB, () => db.query("insert into supplement_logs (supplement_id, client_id, log_date) values ($1,$2,current_date)", [sB, CB]));
  ok((await asUser(TG, () => db.query("select count(*)::int n from supplement_logs where client_id=$1", [CB]))).rows[0].n === 1, "…and the client's ticks");
  ok((await asUser(TX, () => db.query("select count(*)::int n from supplements where client_id = any($1)", [[CG, CB]]))).rows[0].n === 0, "a trainer without a pack sees none");
  // the planner on either side approves the assessment when the plan is ready
  await db.query(`insert into client_intakes (client_id, status, health_done_at, consent_at, parq, sex, age, height_cm, weight_kg, goal, activity, experience, days_per_week, session_min, equipment, diet, meals_per_day)
    values ($1, 'submitted', now(), now(), '{f,f,f,f,f,f,f}', 'male', 35, 172, 80, 'fat_loss', 'light', 'beginner', 3, 60, 'gym', 'omni', 3)`, [CG]).catch((e) => ok(false, `intake fixture: ${e.message}`));
  ok((await asUser(TG, () => db.query("select public.approve_intake($1) s", [CG]))).rows[0].s === "approved", "the gym trainer who plans approves the assessment");
  await expectError("a trainer without a pack can't", () => asUser(TX, () => db.query("select public.approve_intake($1)", [CG])));
  // the doctor's clearance in the health history
  await asService(() => db.query("insert into health_checks (client_id, kind, by_role, by_id, changes) values ($1,'clearance','trainer',$2,'{\"ได้รับใบรับรองแพทย์\"}')", [CG, TG]));
  ok((await asUser(CG, () => db.query("select kind from health_checks where client_id=$1", [CG]))).rows[0]?.kind === "clearance", "a doctor's clearance is kept in the health history");
  await expectError("…with known kinds only", () => asService(() => db.query("insert into health_checks (client_id, kind, by_role, by_id) values ($1,'other','trainer',$2)", [CG, TG])));

  // ================= 20261129000000_coach_profiles.sql: application documents, coach page, changes the admin approves =================
  await db.query("insert into trainer_applications (trainer_id, certification, experience_years, specialties, about) values ($1, 'ISSA CPT, NASM CPT', 6, 'ลดไขมัน, เพาะกาย', 'โค้ชสายวิทย์') on conflict (trainer_id) do nothing", [T]);
  await db.query(fs.readFileSync(path.join(root, "migrations/20261129000000_coach_profiles.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261129000000_coach_profiles.sql"), "utf8")); // safe to run twice
  ok(true, "coach-profiles migration applies (twice)");
  const cpT = (await db.query("select * from coach_profiles where trainer_id=$1", [T])).rows[0];
  if (!cpT || cpT.certs.length !== 2) console.log("coach profile row:", JSON.stringify(cpT));
  ok(cpT && cpT.certs.length === 2 && cpT.certs.every((c) => c.verified === false) && cpT.experience_years === 6, "trainers approved earlier get a page from their application (certificates not yet checked)");
  ok((await db.query("select allowed_mime_types from storage.buckets where id='kyc-docs'")).rows[0].allowed_mime_types.includes("application/pdf"), "kyc-docs takes PDF certificates");
  ok((await db.query("select public from storage.buckets where id='coach-photos'")).rows[0].public === true, "coach-photos is public to read");
  await expectError("…but users can't upload to it (only the server)", () => asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('coach-photos', $1)", [`${T}/me.jpg`])));
  // a new applicant attaches documents in their own folder
  const TN = await mk("newcoach@x.com", { role: "trainer", full_name: "New Coach" });
  const appRow = (files, extra = {}) => ({ certification: "ISSA CPT", experience_years: 3, cert_files: JSON.stringify(files), photo_path: `${TN}/me.jpg`, id_card_path: `${TN}/id.jpg`, id_selfie_path: `${TN}/selfie.jpg`, legal_name: "ฝน สุขใจ", ...extra });
  const putApp = (who, row) => asUser(who, () => db.query(
    `insert into trainer_applications (trainer_id, certification, experience_years, cert_files, photo_path, id_card_path, id_selfie_path, legal_name) values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
     on conflict (trainer_id) do update set cert_files = excluded.cert_files, photo_path = excluded.photo_path returning submitted_at`,
    [TN, row.certification, row.experience_years, row.cert_files, row.photo_path, row.id_card_path, row.id_selfie_path, row.legal_name]));
  await asUser(TN, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${TN}/cert1.pdf`]));
  ok((await putApp(TN, appRow([{ name: "ISSA CPT", path: `${TN}/cert1.pdf` }]))).rows.length === 1, "an applicant sends certificates, photo, ID card and selfie");
  await expectError("…files must be in their own folder", () => putApp(TN, appRow([{ name: "ISSA CPT", path: `${T}/cert1.pdf` }])));
  await expectError("…no path tricks", () => putApp(TN, appRow([{ name: "ISSA CPT", path: `${TN}/../${T}/x.pdf` }])));
  await expectError("…ten certificates at most", () => putApp(TN, appRow(Array.from({ length: 11 }, (_, i) => ({ name: `Cert ${i}`, path: `${TN}/c${i}.pdf` })))));
  await expectError("…the ID card path too", () => putApp(TN, appRow([], { id_card_path: `${T}/id.jpg` })));
  ok((await asUser(T, () => db.query("select count(*)::int n from storage.objects where bucket_id='kyc-docs' and name like $1", [`${TN}/%`]))).rows[0].n === 0, "other trainers can't see an applicant's documents");
  // the page and the requests are written by the server only
  await expectError("a trainer can't write their own page", () => asUser(T, () => db.query("update coach_profiles set headline='ดีที่สุดในโลก' where trainer_id=$1", [T])));
  await expectError("…nor insert a request directly", () => asUser(T, () => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'profile','{}')", [T])));
  ok((await asUser(T, () => db.query("select count(*)::int n from coach_profiles"))).rows[0].n === 1, "a trainer reads their own page row only");
  const reqP = (await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'profile',$2) returning id", [T, { headline: "โค้ชสายวิทย์ ลดไขมันจริง" }]))).rows[0].id;
  await expectError("one waiting request per kind", () => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'profile','{}')", [T])));
  await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, bank_code, account_last4, holder_name, account_enc, bank_book_path) values ($1,'bank','scb','7777','Coach Max','sealed:xyz',$2)", [T, `${T}/book.jpg`]));
  await expectError("a bank request needs the bank, last 4 and name", () => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind) values ($1,'bank')", [T2])));
  await expectError("…and its bank book in the trainer's folder", () => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, bank_code, account_last4, holder_name, bank_book_path) values ($1,'bank','scb','1111','Coach B',$2)", [T2, `${T}/book.jpg`])));
  ok((await asUser(T, () => db.query("select count(*)::int n from coach_profile_requests"))).rows[0].n === 2 && (await asUser(T2, () => db.query("select count(*)::int n from coach_profile_requests"))).rows[0].n === 0, "trainers see their own requests only");
  await expectError("…never the sealed account number", () => asUser(T, () => db.query("select account_enc from coach_profile_requests")));
  await expectError("a rejection needs a note", () => asService(() => db.query("update coach_profile_requests set status='rejected', decided_at=now() where id=$1", [reqP])));
  await asService(() => db.query("update coach_profile_requests set status='approved', decided_at=now() where id=$1", [reqP]));
  ok((await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'profile','{}') returning id", [T]))).rows.length === 1, "after a decision a new request can be sent");
  // the payout account: verified_at is visible to the trainer
  await asService(() => db.query("insert into trainer_bank_accounts (trainer_id, bank_code, account_last4, holder_name, verified_at) values ($1,'kbank','4821','Coach Max', now()) on conflict (trainer_id) do update set verified_at = now()", [T]));
  ok(!!(await asUser(T, () => db.query("select verified_at from trainer_bank_accounts"))).rows[0]?.verified_at, "the trainer sees that the payout account was checked");
  await expectError("…and still can't change it", () => asUser(T, () => db.query("update trainer_bank_accounts set account_last4='0000' returning 1")));
  // the name on the page changes only with the admin's OK
  await expectError("an approved trainer can't rename themselves directly", () => asUser(T, () => db.query("update profiles set full_name='Coach Maximus' where id=$1", [T])));
  ok((await asUser(T, () => db.query("update profiles set phone='0812345678' where id=$1 returning 1", [T]))).rows.length === 1, "…the phone number still changes freely");
  ok((await asUser(TN, () => db.query("update profiles set full_name='New Coach Fon' where id=$1 returning 1", [TN]))).rows.length === 1, "…an applicant still waiting can fix their name");
  ok((await asService(() => db.query("update profiles set full_name='Coach Maximus' where id=$1 returning 1", [T]))).rows.length === 1, "…the server applies an approved name");
  // ทัวร์โค้ช: a bank account sent for checking ticks "เพิ่มบัญชีรับเงิน"
  await asService(() => db.query("delete from trainer_bank_accounts where trainer_id=$1", [T2]));
  ok((await asUser(T2, () => db.query("select public.guide_state() g"))).rows[0].g.bank === false, "no payout account yet: the tour step is open");
  await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, bank_code, account_last4, holder_name) values ($1,'bank','scb','1111','Coach B')", [T2]));
  ok((await asUser(T2, () => db.query("select public.guide_state() g"))).rows[0].g.bank === true, "…sent for checking: done");

  // ================= 20261130000000_paid_first.sql: online coaching starts after the client buys a package =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261130000000_paid_first.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261130000000_paid_first.sql"), "utf8")); // safe to run twice
  ok(true, "paid-first migration applies (twice)");
  const CU = await mk("unpaid@x.com", { role: "client", full_name: "Not Paid Yet", invite_code: code.toLowerCase() }); // joined T with the code, no package
  const paid = async (who, client) => (await asUser(who, () => db.query("select public.client_paid($1) v", [client]))).rows[0].v;
  ok(!(await paid(T, CU)) && !(await paid(CU, CU)), "joined with the code but no package: not paid");
  ok(await paid(T, CB), "a client with a running package: paid");
  ok(!(await paid(T2, CB)), "…another trainer can't ask (false, not the answer)");
  const progU = { ...payload, client_id: CU, title: "Before paying" };
  await expectError("no program before the client buys a package", () => asUser(T, () => db.query("select create_program($1)", [progU])));
  await expectError("…no meal plan from the online coach either", () => asUser(T, () => db.query("select create_meal_plan($1) id", [{ ...mpG, client_id: CU, title: "Before paying" }])));
  ok(!(await can(T, CU)), "…nor supplements (they follow can_plan_meals)");
  await expectError("…and no form check from the client", () => asUser(CU, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Squat',$2)", [CU, `${CU}/s.mp4`])));
  ok((await asUser(CU, () => db.query("select count(*)::int n from programs"))).rows[0].n === 0, "the client sees nothing sent");
  // chat stays open: questions before buying
  const relU = (await db.query("select id from coaching_relationships where client_id=$1 and status='active'", [CU])).rows[0].id;
  ok((await asUser(CU, () => db.query("insert into messages (relationship_id, sender_id, body) values ($1,$2,'สนใจแพ็กไหนดีครับ') returning id", [relU, CU]))).rows.length === 1, "chat works before paying");
  // pays: everything opens
  await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now(), now() + interval '30 days')", [CU, onlinePkg]);
  ok(await paid(T, CU), "after paying: paid");
  ok(!!(await asUser(T, () => db.query("select create_program($1) id", [progU]))).rows[0].id, "…the coach sends the program");
  ok(await can(T, CU), "…and plans meals");
  ok((await asUser(CU, () => db.query("insert into form_checks (client_id, exercise_name, video_path) values ($1,'Squat',$2) returning id", [CU, `${CU}/s.mp4`]))).rows.length === 1, "…and the client sends form checks");
  // a package that ran out: no new program until renewed (what was sent stays)
  await db.query("update subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '1 day' where client_id=$1", [CU]);
  await expectError("package ran out: no new program", () => asUser(T, () => db.query("select create_program($1)", [{ ...progU, title: "After it ran out" }])));
  ok((await asUser(CU, () => db.query("select count(*)::int n from programs"))).rows[0].n === 1, "…the one sent while paid stays");
  // a renewal bought to start later counts as paid
  await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() + interval '2 days', now() + interval '32 days')", [CU, onlinePkg]);
  ok(await paid(T, CU), "a package bought to start soon counts");
  // the gym side doesn't change: a trainer at the gym plans meals while no online package runs
  ok(await can(TG, CG), "gym-only client: the gym trainer still plans meals");

  // ================= 20261201000000_price_requests.sql: a higher price, with the proof, approved by the admin =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261201000000_price_requests.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261201000000_price_requests.sql"), "utf8")); // safe to run twice
  ok(true, "price-requests migration applies (twice)");
  const askP = (c) => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2) returning id", [TG, c]));
  const proofP = [{ name: "ตารางราคาเดิม", path: `${TG}/prices.jpg` }];
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind='price'", [TG]);
  const priceReq = (await askP({ rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: proofP })).rows[0].id;
  ok(!!priceReq, "a price request with a reason and proof is stored");
  await expectError("one waiting price request at a time", () => askP({ rate: 130000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,300 มา 3 ปี", link: "https://example.com/p" }));
  await db.query("delete from coach_profile_requests where id=$1", [priceReq]);
  await expectError("…trial above the session price refused", () => askP({ rate: 100000, trial: 120000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: proofP }));
  await expectError("…no proof refused", () => askP({ rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: [] }));
  await expectError("…a short reason refused", () => askP({ rate: 120000, trial: 60000, reason: "แพง", files: proofP }));
  await expectError("…proof from another trainer's folder refused", () => askP({ rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: [{ name: "x", path: `${T}/x.jpg` }] }));
  await expectError("…not a number refused", () => askP({ rate: "1200", trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: proofP }));
  await expectError("…a fake link refused", () => askP({ rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: [], link: "javascript:alert(1)" }));
  ok((await askP({ rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", link: "https://example.com/prices" })).rows.length === 1, "…a link alone is proof enough");
  await expectError("a trainer can't send it directly", () => asUser(TG, () => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2)", [TG, { rate: 120000, trial: 60000, reason: "สอนที่ยิมเดิมราคา 1,200 มา 3 ปี", files: proofP }])));
  ok((await asUser(TG, () => db.query("select changes->>'rate' r from coach_profile_requests where kind='price'"))).rows[0]?.r === "120000", "the trainer reads their own price request");
  await expectError("a trainer can't set their own special price", () => asUser(TG, () => db.query("update onsite_profiles set admin_rate=500000, admin_trial=100000 where trainer_id=$1", [TG])));

  // ================= 20261202000000_online_prices.sql: a coach's own price for online packages, approved by the admin =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261202000000_online_prices.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261202000000_online_prices.sql"), "utf8")); // safe to run twice
  ok(true, "online-prices migration applies (twice)");
  const pair = (await db.query("select trainer_id, client_id from coaching_relationships where status='active' order by started_at limit 1")).rows[0];
  const OC = pair.trainer_id, OCL = pair.client_id;
  const strangerClient = (await db.query("select id from profiles where role='client' and id not in (select client_id from coaching_relationships where trainer_id=$1 and status='active') limit 1", [OC])).rows[0].id;
  const pkgs = (await db.query("select id, price_satang from packages where price_satang > 0 order by sort_order limit 2")).rows;
  const proofO = [{ name: "ราคาคอร์สเดิม", path: `${OC}/old-price.jpg` }];
  const why = "รับลูกค้าออนไลน์ราคานี้มา 2 ปี มีผลงานลูกค้า";
  const askO = (c) => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'online_price',$2) returning id", [OC, c]));
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind in ('online_price','price')", [OC]);
  const oreq = (await askO({ prices: [{ package_id: pkgs[0].id, price: pkgs[0].price_satang + 50000 }], reason: why, files: proofO })).rows[0].id;
  ok(!!oreq, "an online price request with prices, a reason and proof is stored");
  await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2)", [OC, { rate: 120000, trial: 60000, reason: why, files: proofO }]));
  ok(true, "…a ที่ยิม price request may wait at the same time");
  await expectError("one waiting online price request at a time", () => askO({ prices: [{ package_id: pkgs[1].id, price: pkgs[1].price_satang + 100 }], reason: why, link: "https://example.com/x" }));
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind in ('online_price','price')", [OC]);
  await expectError("…no prices refused", () => askO({ prices: [], reason: why, files: proofO }));
  await expectError("…the same package twice refused", () => askO({ prices: [{ package_id: pkgs[0].id, price: 400000 }, { package_id: pkgs[0].id, price: 500000 }], reason: why, files: proofO }));
  await expectError("…half a satang refused", () => askO({ prices: [{ package_id: pkgs[0].id, price: 400000.5 }], reason: why, files: proofO }));
  await expectError("…not a package id refused", () => askO({ prices: [{ package_id: "x", price: 400000 }], reason: why, files: proofO }));
  await expectError("…no proof refused", () => askO({ prices: [{ package_id: pkgs[0].id, price: 400000 }], reason: why, files: [] }));
  await expectError("…proof outside the coach's folder refused", () => askO({ prices: [{ package_id: pkgs[0].id, price: 400000 }], reason: why, files: [{ name: "x", path: `${OCL}/x.jpg` }] }));
  await expectError("a coach can't send it directly", () => asUser(OC, () => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'online_price',$2)", [OC, { prices: [{ package_id: pkgs[0].id, price: 400000 }], reason: why, files: proofO }])));

  const setPrice = (pkg, price) => asService(() => db.query("insert into coach_package_prices (trainer_id, package_id, price_satang) values ($1,$2,$3) on conflict (trainer_id, package_id) do update set price_satang = excluded.price_satang", [OC, pkg, price]));
  await expectError("a coach price below the package price is refused", () => setPrice(pkgs[0].id, pkgs[0].price_satang - 100));
  await expectError("…and more than 5 times it", () => setPrice(pkgs[0].id, pkgs[0].price_satang * 5 + 100));
  await setPrice(pkgs[0].id, pkgs[0].price_satang + 50000);
  ok(true, "an approved coach price is stored");
  ok((await asUser(OC, () => db.query("select price_satang from coach_package_prices"))).rows[0]?.price_satang === pkgs[0].price_satang + 50000, "the coach reads their own price");
  ok((await asUser(OCL, () => db.query("select price_satang from coach_package_prices where trainer_id=$1", [OC]))).rows.length === 1, "their client reads it (what they will pay)");
  ok((await asUser(strangerClient, () => db.query("select 1 from coach_package_prices where trainer_id=$1", [OC]))).rows.length === 0, "another coach's client doesn't");
  await expectError("a coach can't change their own price", () => asUser(OC, () => db.query("update coach_package_prices set price_satang = price_satang * 2 where trainer_id=$1", [OC])));
  await expectError("…nor add one", () => asUser(OC, () => db.query("insert into coach_package_prices (trainer_id, package_id, price_satang) values ($1,$2,$3)", [OC, pkgs[1].id, pkgs[1].price_satang * 2])));
  await expectError("visitors can't read coach prices", () => db.query("set role anon; select 1 from coach_package_prices; reset role").finally(() => db.query("reset role")));
  await db.query("delete from coach_package_prices where trainer_id=$1", [OC]);

  // ================= 20261203000000_monthly_unlimited.sql: เหมารายเดือน at the gym, once a day until it ends =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261203000000_monthly_unlimited.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261203000000_monthly_unlimited.sql"), "utf8")); // safe to run twice
  ok(true, "monthly-unlimited migration applies (twice)");
  const gM = (await db.query("select id from gyms order by created_at limit 1")).rows[0].id;
  const mkMonthly = (extra = {}) => {
    const x = { client: C2, months: 3, price: 2850000, venue: 150000, mode: "gym", ...extra };
    return asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,$4,'monthly',$5,$6,$7,$8,'mock') returning id",
      [x.client, T, x.mode === "gym" ? gM : null, x.mode, x.months, x.price, x.venue, x.price + x.venue * x.months]));
  };
  const km = (await mkMonthly()).rows[0].id;
  ok(!!km, "a 3-month plan: the trainer's part + the gym's monthly entry × 3");
  await expectError("…only at a gym (not at the client's place)", () => asService(() => db.query(`insert into session_packs (client_id, trainer_id, mode, kind, sessions, price_satang, total_satang, place_label, place_address, place_lat, place_lng, provider) values ($1,$2,'mobile','monthly',3,2850000,2850000,'คอนโด','คอนโด ซอยอารีย์ 5 ห้อง 1203',13.779,100.545,'mock')`, [C2, T])));
  await expectError("…12 months at most", () => mkMonthly({ months: 13 }));
  await expectError("packs by the session are still 1, 10 or 20", () => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',3,100000,0,100000,'mock')", [C2, T, gM])));
  ok((await asService(() => db.query("insert into session_offers (trainer_id, gym_id, kind, sessions, expires_at) values ($1,$2,'monthly',6, now() + interval '7 days') returning id", [T, gM]))).rows.length === 1, "an offer for a 6-month plan");
  await expectError("…an offer for 5 sessions is still refused", () => asService(() => db.query("insert into session_offers (trainer_id, gym_id, sessions, expires_at) values ($1,$2,5, now())", [T, gM])));
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '10 days', fee_pct=17, hold_days=5, gym_fee_pct=15, gym_hold_days=3, expires_on=(now() at time zone 'Asia/Bangkok')::date + 80 where id=$1", [km]));
  // book far from the trainer's other sessions (days 30+)
  const mDay = (n, h = 10) => `(date_trunc('day', now() at time zone 'Asia/Bangkok') + interval '${n} days' + interval '${h} hours') at time zone 'Asia/Bangkok'`;
  const bookM = (n, h) => asService(() => db.query(`select book_session($1, ${mDay(n, h)}, $2) id`, [km, C2]));
  ok((await bookM(30, 9)).rows[0].id, "a monthly plan books a session");
  await expectError("…but once a day", () => bookM(30, 17));
  ok((await bookM(31, 9)).rows[0].id && (await bookM(32, 9)).rows[0].id && (await bookM(33, 9)).rows[0].id, "…every day if they like (no count limit)");
  await expectError("…not after the plan ends", () => bookM(85, 9));
  await asService(() => db.query("update onsite_sessions set status='canceled' where pack_id=$1 and starts_at = " + mDay(31, 9), [km]));
  ok((await bookM(31, 18)).rows[0].id, "a session canceled in time frees that day again");
  // money: the trainer's part (paid like a pack) and the gym's monthly entry × months
  const tbm = (await asService(() => db.query("select available from trainer_balance($1)", [T]))).rows[0];
  ok(Number(tbm.available) >= 2850000 - Math.round(2850000 * 0.17), "the trainer's wallet counts the plan after the hold");
  const gbm = (await asService(() => db.query("select available + pending as all from gym_balance($1)", [gM]))).rows[0];
  ok(Number(gbm.all) >= 150000 * 3 - Math.round(150000 * 3 * 0.15), "the gym's wallet counts its monthly entry × months");
  // the trainer's monthly price is the server's to write
  await expectError("a trainer can't give themselves a special monthly price", () => asUser(T, () => db.query("update onsite_profiles set admin_monthly=9000000 where trainer_id=$1", [T])));
  // a price request may carry the monthly price
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind='price'", [T]);
  ok((await asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2) returning id", [T, { rate: 120000, trial: 60000, monthly: 1200000, reason: "รับลูกค้าเหมาเดือนละ 12,000 มา 2 ปี", link: "https://example.com/m" }]))).rows.length === 1, "a price request with a monthly price");
  await expectError("…a monthly price that isn't whole satang is refused", () => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2)", [TG, { rate: 120000, trial: 60000, monthly: 1200000.5, reason: "รับลูกค้าเหมาเดือนละ 12,000 มา 2 ปี", link: "https://example.com/m" }])));
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind='price'", [T]);

  // ================= 20261204000000_pack_requests.sql: a client asks for more time (illness) or a refund (changed mind) =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261204000000_pack_requests.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261204000000_pack_requests.sql"), "utf8")); // safe to run twice
  ok(true, "pack-requests migration applies (twice)");
  const prIns = (x) => asService(() => db.query("insert into pack_requests (pack_id, client_id, kind, reason, days, note, files) values ($1,$2,$3,$4,$5,$6,$7) returning id",
    [x.pack ?? km, x.client ?? C2, x.kind ?? "extend", x.reason ?? "sick", x.days === undefined ? 14 : x.days, x.note ?? "เป็นไข้หวัดใหญ่ หมอให้พัก 2 สัปดาห์", JSON.stringify(x.files ?? [{ name: "ใบรับรองแพทย์", path: `${C2}/1-a.jpg` }])]));
  const ext1 = (await prIns({})).rows[0].id;
  ok(!!ext1, "an extension request with a doctor's note in the client's folder");
  await expectError("…one waiting request per pack", () => prIns({}));
  await db.query("update pack_requests set status='withdrawn' where id=$1", [ext1]);
  await expectError("…a file outside the client's folder is refused", () => prIns({ files: [{ name: "x", path: `${C1}/1-a.jpg` }] }));
  await expectError("…four files is too many", () => prIns({ files: [1, 2, 3, 4].map((i) => ({ name: "x", path: `${C2}/${i}.jpg` })) }));
  await expectError("…an extension needs the days", () => prIns({ days: null }));
  await expectError("…a refund is for a change of mind, with no days and no files", () => prIns({ kind: "refund", reason: "sick", days: null, files: [] }));
  await expectError("…nor a refund with a doctor's note", () => prIns({ kind: "refund", reason: "changed_mind", days: null }));
  await expectError("a client can't write requests directly", () => asUser(C2, () => db.query("insert into pack_requests (pack_id, client_id, kind, reason, days) values ($1,$2,'extend','sick',30)", [km, C2])));
  ok((await asUser(C2, () => db.query("select id from pack_requests where pack_id=$1", [km]))).rows.length >= 1, "the client reads their own requests");
  ok((await asUser(C1, () => db.query("select id from pack_requests where pack_id=$1", [km]))).rows.length === 0, "…another client doesn't");
  ok((await asUser(T, () => db.query("select id from pack_requests where pack_id=$1", [km]))).rows.length === 0, "…nor the trainer (no reasons or doctor's notes)");
  await expectError("…nor can anyone change a decision", () => asUser(C2, () => db.query("update pack_requests set status='approved', granted_days=90 where id=$1", [ext1])));
  // a refund waiting: the pack can't book
  const ref1 = (await prIns({ kind: "refund", reason: "changed_mind", days: null, files: [], note: null })).rows[0].id;
  await expectError("a pack waiting for its refund can't book", () => asService(() => db.query(`select book_session($1, ${mDay(40, 9)}, $2)`, [km, C2])));
  await db.query("update pack_requests set status='rejected', decision_note='เทรนไปแล้ว' where id=$1", [ref1]);
  ok((await asService(() => db.query(`select book_session($1, ${mDay(40, 9)}, $2) id`, [km, C2]))).rows[0].id, "…turned down, it books again");
  // an approved extension: only with the days granted
  await expectError("days granted only on an approved extension", () => db.query("update pack_requests set granted_days=30 where id=$1", [ref1]));
  // packs by the session past their end can't book either (the server checked it before; now the database too)
  const old = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,800000,0,800000,'mock') returning id", [C2, T, gM]))).rows[0].id;
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '100 days', fee_pct=17, hold_days=7, gym_fee_pct=15, gym_hold_days=7, expires_on=(now() at time zone 'Asia/Bangkok')::date - 1 where id=$1", [old]));
  await expectError("an expired pack can't book", () => asService(() => db.query(`select book_session($1, ${mDay(41, 9)}, $2)`, [old, C2])));
  await asService(() => db.query("update session_packs set expires_on=(now() at time zone 'Asia/Bangkok')::date + 60 where id=$1", [old]));
  ok((await asService(() => db.query(`select book_session($1, ${mDay(41, 9)}, $2) id`, [old, C2]))).rows[0].id, "…extended by the admin, it books");
  // a refund waiting: the pack's money can't be withdrawn (trainer and gym), back once it's turned down
  const rtb0 = (await asService(() => db.query("select available, pending from trainer_balance($1)", [T]))).rows[0];
  const rgb0 = (await asService(() => db.query("select available, pending from gym_balance($1)", [gM]))).rows[0];
  const ref2 = (await prIns({ kind: "refund", reason: "changed_mind", days: null, files: [], note: null })).rows[0].id;
  const rtb1 = (await asService(() => db.query("select available, pending from trainer_balance($1)", [T]))).rows[0];
  const rgb1 = (await asService(() => db.query("select available, pending from gym_balance($1)", [gM]))).rows[0];
  ok(Number(rtb1.available) < Number(rtb0.available) && Number(rtb1.pending) > Number(rtb0.pending), "the trainer can't withdraw a pack waiting for its refund");
  ok(Number(rgb1.available) <= Number(rgb0.available) && Number(rgb1.pending) > Number(rgb0.pending), "…nor the gym its entry part");
  await db.query("update pack_requests set status='rejected', decision_note='เทรนไปแล้ว' where id=$1", [ref2]);
  const rtb2 = (await asService(() => db.query("select available from trainer_balance($1)", [T]))).rows[0];
  ok(Number(rtb2.available) === Number(rtb0.available), "…turned down, it's withdrawable again");

  // ================= 20261205000000_pack_sizes.sql: the admin's pack sizes, 1–100 sessions =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261205000000_pack_sizes.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261205000000_pack_sizes.sql"), "utf8")); // safe to run twice
  ok(true, "pack-sizes migration applies (twice)");
  const mkSized = (kind, n) => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,$4,$5,$6,0,$6,'mock') returning id", [C2, T, gM, kind, n, 1000000]));
  ok((await mkSized("pack", 30)).rows.length === 1 && (await mkSized("pack", 50)).rows.length === 1, "packs of 30 and 50 sessions");
  await expectError("…not over 100", () => mkSized("pack", 101));
  await expectError("…a trial is always 1 session", () => mkSized("trial", 2));
  ok((await asService(() => db.query("insert into session_offers (trainer_id, gym_id, kind, sessions, expires_at) values ($1,$2,'pack',40, now() + interval '7 days') returning id", [T, gM]))).rows.length === 1, "an offer of 40 sessions");
  await expectError("…an offer of 0 sessions is refused", () => asService(() => db.query("insert into session_offers (trainer_id, gym_id, kind, sessions, expires_at) values ($1,$2,'pack',0, now())", [T, gM])));
  await expectError("monthly plans are still 1–12 months at a gym", () => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'gym','monthly',13,1000000,0,1000000,'mock')", [C2, T, gM])));

  // ================= 20261206000000_plan_prices.sql: a price for each pack (README 6.37) =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261206000000_plan_prices.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261206000000_plan_prices.sql"), "utf8")); // safe to run twice
  ok(true, "plan-prices migration applies (twice)");
  const pp = (plan, price, src = "admin", who = T) => asService(() => db.query("insert into onsite_plan_prices (trainer_id, plan, price_satang, source) values ($1,$2,$3,$4) on conflict (trainer_id, plan) do update set price_satang = excluded.price_satang, source = excluded.source returning plan", [who, plan, price, src]));
  ok((await pp("p10", 1200000)).rows.length === 1 && (await pp("m3", 3000000, "own")).rows.length === 1 && (await pp("p100", 9000000)).rows.length === 1, "a price for 10 sessions, for 3 months, for 100 sessions");
  for (const bad of ["p1", "p101", "m13", "m0", "x10", "p10;"]) await expectError(`…not for "${bad}"`, () => pp(bad, 100000));
  await expectError("…nor from someone else than the admin or the trainer", () => pp("p20", 100000, "client"));
  ok((await asUser(T, () => db.query("select plan from onsite_plan_prices where trainer_id=$1", [T]))).rows.length >= 3, "the trainer reads their own pack prices");
  ok((await asUser(C2, () => db.query("select plan from onsite_plan_prices where trainer_id=$1", [T]))).rows.length === 0, "…a client doesn't (the app shows the one price they pay)");
  await expectError("a trainer can't write a pack price", () => asUser(T, () => db.query("insert into onsite_plan_prices (trainer_id, plan, price_satang, source) values ($1,'p20',100,'admin')", [T])));
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind='price'", [T]);
  const priceReq2 = (changes) => asService(() => db.query("insert into coach_profile_requests (trainer_id, kind, changes) values ($1,'price',$2) returning id", [T, changes]));
  const askBase = { rate: 120000, trial: 60000, reason: "สอนแพ็ก 10 ครั้งที่ยิมเดิม 12,000 มา 2 ปี", link: "https://example.com/p" };
  ok((await priceReq2({ ...askBase, plans: { p10: 1200000, m3: 3000000 }, fields: ["p10", "m3"] })).rows.length === 1, "a price request with pack prices");
  await db.query("delete from coach_profile_requests where trainer_id=$1 and kind='price'", [T]);
  await expectError("…a pack key that isn't one", () => priceReq2({ ...askBase, plans: { p1: 50000 } }));
  await expectError("…a price that isn't whole satang", () => priceReq2({ ...askBase, plans: { p10: 1200000.5 } }));
  await expectError("…a pack price that isn't a number", () => priceReq2({ ...askBase, plans: { p10: "lots" } }));

  // ================= 20261207000000_gym_entry.sql: the day pass is the entry; trainers pay it too (README 6.39) =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261207000000_gym_entry.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261207000000_gym_entry.sql"), "utf8")); // safe to run twice
  ok(true, "gym-entry migration applies (twice)");
  await db.query("update gyms set partner=true, paused=false, trainer_policy='member' where id=$1", [g1]);
  await asService(() => db.query("update gym_products set active=false where gym_id=$1 and kind='day'", [g1]));
  const fee1 = async () => Number((await db.query("select venue_fee_satang v from gyms where id=$1", [g1])).rows[0].v);
  ok((await fee1()) === 0, "no day pass on sale: no entry");
  const dp1 = (await asService(() => db.query("insert into gym_products (gym_id, kind, name, price_satang, days, entries) values ($1,'day','บัตร 1 วัน',18000,1,1) returning id", [g1]))).rows[0].id;
  await asService(() => db.query("insert into gym_products (gym_id, kind, name, price_satang, days, entries) values ($1,'day','บัตรวันธรรมดา',15000,1,1)", [g1]));
  ok((await fee1()) === 15000, "the entry follows the gym's cheapest day pass (฿150)");
  await asService(() => db.query("update gym_products set price_satang=12000 where id=$1", [dp1]));
  ok((await fee1()) === 12000, "…a new price, a new entry");
  await asService(() => db.query("update gym_products set active=false where id=$1", [dp1]));
  ok((await fee1()) === 15000, "…taken off sale, the next one");
  await expectError("the gym can't set a cheaper entry by hand (owner role)", () => asUser(GO, () => db.query("update gyms set venue_fee_satang=5000 where id=$1", [g1])));
  // the trainer's day pass at booking
  const tf = (who, day = "current_date") => asService(() => db.query(`select trainer_entry_fee($1,$2,${day}) f`, [who, g1])).then((r) => Number(r.rows[0].f));
  await db.query("delete from gym_orders where buyer_id=$1 and gym_id=$2", [T, g1]);
  ok((await tf(T)) === 15000, "an outside trainer with no card: the day pass");
  await asService(() => db.query(`insert into gym_orders (gym_id, buyer_id, kind, name, price_satang, days, provider, code, status, paid_at, fee_pct, hold_days, starts_on, ends_on)
    values ($1,$2,'member','สมาชิก 1 เดือน',129000,30,'mock','TMEM2345','paid', now(), 15, 3, current_date, current_date + 29)`, [g1, T]));
  ok((await tf(T)) === 0 && (await tf(T, "current_date + 40")) === 15000, "a membership covers its days only");
  await db.query("update gyms set trainer_policy='pass' where id=$1", [g1]);
  ok((await tf(T)) === 15000, "a gym that asks for its trainer pass: a membership isn't enough");
  await db.query("update gyms set trainer_policy='member' where id=$1", [g1]);
  await asService(() => db.query("insert into gym_trainers (gym_id, trainer_id, added_by) values ($1,$2,$3) on conflict do nothing", [g1, TG, GO]));
  ok((await tf(TG)) === 0, "the gym's own trainer pays nothing");
  ok((await asUser(GO, () => db.query("select trainer_id from gym_trainers where gym_id=$1", [g1]))).rows.length === 1, "the gym's staff read its own trainers");
  ok((await asUser(TG, () => db.query("select gym_id from gym_trainers where trainer_id=$1", [TG]))).rows.length === 1, "…the trainer reads their own");
  ok((await asUser(C1, () => db.query("select gym_id from gym_trainers"))).rows.length === 0, "…nobody else");
  await expectError("the gym owner can't write it directly (the server does, after its checks)", () => asUser(GO, () => db.query("insert into gym_trainers (gym_id, trainer_id) values ($1,$2)", [g1, T])));
  await expectError("…nor a trainer make themselves one", () => asUser(T, () => db.query("insert into gym_trainers (gym_id, trainer_id) values ($1,$2)", [g1, T])));
  // a session booked by a trainer without a card carries the day pass; their wallet and the gym's move
  await db.query("delete from gym_orders where buyer_id=$1 and gym_id=$2", [T, g1]);
  const ke = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,800000,15000,950000,'mock') returning id", [C2, T, g1]))).rows[0].id;
  await asService(() => db.query("update session_packs set status='paid', paid_at=now() - interval '20 days', fee_pct=17, hold_days=7, gym_fee_pct=15, gym_hold_days=3, expires_on=(now() at time zone 'Asia/Bangkok')::date + 60 where id=$1", [ke]));
  const etb0 = (await asService(() => db.query("select available, pending from trainer_balance($1)", [T]))).rows[0];
  const egb0 = (await asService(() => db.query("select available, pending from gym_balance($1)", [g1]))).rows[0];
  const se = (await asService(() => db.query(`select book_session($1, ${mDay(50, 7)}, $2) id`, [ke, C2]))).rows[0].id;
  ok(Number((await db.query("select trainer_entry_satang e from onsite_sessions where id=$1", [se])).rows[0].e) === 15000, "booked: the trainer's day pass ฿150 is on the session");
  const etb1 = (await asService(() => db.query("select available, pending from trainer_balance($1)", [T]))).rows[0];
  ok(Number(etb1.pending) === Number(etb0.pending) - 15000 && Number(etb1.available) === Number(etb0.available), "…waiting off the trainer's pending");
  await db.query("update onsite_sessions set status='done', starts_at = now() - interval '5 days' where id=$1", [se]);
  const etb2 = (await asService(() => db.query("select available from trainer_balance($1)", [T]))).rows[0];
  const egb2 = (await asService(() => db.query("select available from gym_balance($1)", [g1]))).rows[0];
  ok(Number(etb2.available) === Number(etb0.available) - 15000, `held: off what the trainer can withdraw (${Number(etb2.available) - Number(etb0.available)})`);
  ok(Number(egb2.available) - Number(egb0.available) === 15000 - Math.round(15000 * 0.15), `…and the gym gets it, less the fee (${Number(egb2.available) - Number(egb0.available)})`);
  await db.query("update onsite_sessions set status='canceled' where id=$1", [se]);
  ok(Number((await asService(() => db.query("select available from trainer_balance($1)", [T]))).rows[0].available) === Number(etb0.available), "a canceled session costs the trainer nothing");
  const sg = (await asService(() => db.query(`select book_session($1, ${mDay(51, 7)}, $2) id`, [ke, C2]))).rows[0].id;
  await asService(() => db.query("insert into gym_trainers (gym_id, trainer_id) values ($1,$2) on conflict do nothing", [g1, T]));
  const sg2 = (await asService(() => db.query(`select book_session($1, ${mDay(52, 7)}, $2) id`, [ke, C2]))).rows[0].id;
  ok(Number((await db.query("select trainer_entry_satang e from onsite_sessions where id=$1", [sg2])).rows[0].e) === 0 && Number((await db.query("select trainer_entry_satang e from onsite_sessions where id=$1", [sg])).rows[0].e) === 15000, "made one of the gym's own: no entry on later bookings (the server clears booked ones)");
  await db.query("delete from gym_trainers where gym_id=$1 and trainer_id=$2", [g1, T]);
  ok((await asUser(T, () => db.query("select trainer_entry_satang from onsite_sessions where id=$1", [sg]))).rows.length === 1, "the trainer reads what a session costs them");
  // a monthly plan with the gym's membership
  const mkMem = (member, venue = 0) => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, venue_fee_satang, member_fee_satang, total_satang, provider) values ($1,$2,$3,'gym','monthly',3,2850000,$4,$5,$6,'mock') returning id",
    [C2, T, g1, venue, member, 2850000 + venue * 3 + member]));
  ok((await mkMem(349000)).rows.length === 1, "a 3-month plan with the gym's 3-month membership (฿3,490) in the total");
  await expectError("…the total must add up", () => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, mode, kind, sessions, price_satang, member_fee_satang, total_satang, provider) values ($1,$2,$3,'gym','monthly',3,2850000,349000,2850000,'mock')", [C2, T, g1])));
  await expectError("…a membership only comes with a monthly plan", () => asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, member_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',10,800000,1000,801000,'mock')", [C2, T, g1])));
  ok((await asUser(C2, () => db.query("select member_fee_satang from session_packs where client_id=$1 and member_fee_satang > 0", [C2]))).rows.length >= 1, "the client sees the membership part of their plan");
  // the membership order a plan makes: waits with a refund of the plan
  const mPlan = (await mkMem(349000)).rows[0].id;
  const mo = (await asService(() => db.query(`insert into gym_orders (gym_id, buyer_id, kind, name, price_satang, days, provider, provider_ref, code, status, paid_at, fee_pct, hold_days, starts_on, ends_on)
    values ($1,$2,'member','สมาชิก 3 เดือน',349000,92,'onsite_pack',$3,'PKMEM234','paid', now() - interval '10 days', 15, 3, current_date - 10, current_date + 81) returning id`, [g1, C2, mPlan]))).rows[0].id;
  ok(!!mo, "paid: the membership order (a card the counter scans)");
  const mgA = (await asService(() => db.query("select available, pending from gym_balance($1)", [g1]))).rows[0];
  const mref = (await asService(() => db.query("insert into pack_requests (pack_id, client_id, kind, reason) values ($1,$2,'refund','changed_mind') returning id", [mPlan, C2]))).rows[0].id;
  const mgB = (await asService(() => db.query("select available, pending from gym_balance($1)", [g1]))).rows[0];
  ok(Number(mgA.available) - Number(mgB.available) === 349000 - Math.round(349000 * 0.15), "a refund of the plan waiting: the gym can't withdraw its membership part");
  await db.query("update pack_requests set status='rejected', decision_note='ใช้ไปแล้ว' where id=$1", [mref]);
  ok(Number((await asService(() => db.query("select available from gym_balance($1)", [g1]))).rows[0].available) === Number(mgA.available), "…turned down, it's back");
  await expectError("a user can't run the entry function", () => asUser(T, () => db.query("select trainer_entry_fee($1,$2,current_date)", [T, g1])));

  // ================= 20261208000000_meal_planner.sql: one planner for meals and supplements, the client picks =================
  await db.query(fs.readFileSync(path.join(root, "migrations/20261208000000_meal_planner.sql"), "utf8"));
  await db.query(fs.readFileSync(path.join(root, "migrations/20261208000000_meal_planner.sql"), "utf8")); // safe to run twice
  ok(true, "meal-planner migration applies (twice)");
  const CP = await mk("picks@x.com", { role: "client", full_name: "Pick Client", invite_code: code.toLowerCase() }); // online with T
  await db.query("insert into subscriptions (client_id, package_id, status, current_period_start, current_period_end) values ($1,$2,'active', now() - interval '3 days', now() + interval '27 days')", [CP, onlinePkg]);
  const kP = await packFor(CP, TX);
  const mstate = async (who) => (await asUser(who, () => db.query("select meal_planner_state($1) s", [CP]))).rows[0].s;
  ok((await can(T, CP)) && !(await can(TX, CP)), "online coach and a gym trainer: the online coach plans until the client picks");
  const mst0 = await mstate(CP);
  ok(mst0.planner.id === T && mst0.planner.side === "online" && mst0.choices.length === 2 && !mst0.pending, "the client sees who plans and both trainers to pick from");
  await expectError("a trainer they don't train with can't be picked", () => asUser(CP, () => db.query("select ask_meal_planner($1)", [TG])));
  await expectError("the one who plans already can't be asked", () => asUser(CP, () => db.query("select ask_meal_planner($1)", [T])));
  const mpk = (await asUser(CP, () => db.query("select ask_meal_planner($1) id", [TX]))).rows[0].id;
  ok((await can(T, CP)) && !(await can(TX, CP)) && (await mstate(TX)).pending?.trainer_id === TX, "asked: nothing changes until the gym trainer accepts; he sees the request");
  await expectError("someone else can't accept it", () => asUser(T, () => db.query("select answer_meal_planner($1, true)", [mpk])));
  await expectError("…nor write the picks directly", () => asUser(CP, () => db.query("insert into meal_planner_picks (client_id, trainer_id, status) values ($1,$2,'active')", [CP, TX])));
  const mans = (await asUser(TX, () => db.query("select answer_meal_planner($1, true) r", [mpk]))).rows[0].r;
  ok(mans.before === T && mans.client_id === CP, "accepted: the coach before is named, to be told");
  ok((await can(TX, CP)) && !(await can(T, CP)), "…now the gym trainer plans, the online coach reads only");
  const mpP = { ...mpG, client_id: CP, title: "Gym-planned" };
  ok(!!(await asUser(TX, () => db.query("select create_meal_plan($1) id", [mpP]))).rows[0].id, "…he writes the plan");
  await expectError("…the online coach can't", () => asUser(T, () => db.query("select create_meal_plan($1) id", [{ ...mpP, title: "Online try" }])));
  ok((await asUser(T, () => db.query("select count(*)::int n from meal_plans where client_id=$1", [CP]))).rows[0].n === 1, "…but reads it");
  await asUser(CP, () => db.query("insert into meal_logs (client_id, log_date, photo_path) values ($1, current_date, $2)", [CP, `${CP}/m1.jpg`]));
  ok((await asUser(T, () => db.query("select count(*)::int n from meal_logs where client_id=$1", [CP]))).rows[0].n === 1 && (await asUser(TX, () => db.query("select count(*)::int n from meal_logs where client_id=$1", [CP]))).rows[0].n === 1, "meal photos: the planner and the paid online coach both see them");
  ok((await mstate(CP)).planner.chosen === true && (await mstate(T)).planner.id === TX, "both sides read who plans");
  // back to the online coach: asked again, the coach says no → nothing changes; withdraw works
  const mpk2 = (await asUser(CP, () => db.query("select ask_meal_planner($1) id", [T]))).rows[0].id;
  await asUser(T, () => db.query("select answer_meal_planner($1, false)", [mpk2]));
  ok((await can(TX, CP)), "the coach declines: the gym trainer keeps planning");
  await asUser(CP, () => db.query("select ask_meal_planner($1)", [T]));
  ok((await asUser(CP, () => db.query("select withdraw_meal_planner() w"))).rows[0].w === true && !(await mstate(CP)).pending, "the client takes a request back");
  // the gym pack ends: the pick lapses, the online coach plans again
  await asService(() => db.query("update session_packs set expires_on = current_date - 1 where id=$1", [kP]));
  ok((await can(T, CP)) && !(await can(TX, CP)), "the picked trainer's pack ended: back to the online coach");
  await expectError("a stranger can't read the state", () => asUser(C1, () => db.query("select meal_planner_state($1)", [CP])));
  await expectError("users can't call the inner function", () => asUser(T, () => db.query("select meal_planner_of($1)", [CP])));

  {
  // ================= 20261208010000_self_edits.sql + 20261208020000_admin_data.sql =================
  for (const f of ["20261208010000_self_edits.sql", "20261208020000_admin_data.sql"]) {
    await db.query(fs.readFileSync(path.join(root, "migrations", f), "utf8"));
    await db.query(fs.readFileSync(path.join(root, "migrations", f), "utf8")); // safe to run twice
  }
  ok(true, "self-edit and admin-data migrations apply (twice)");
  const AD1 = await mk("ops1@x.com", { full_name: "Ops One" });
  const AD2 = await mk("ops2@x.com", { full_name: "Ops Two" });
  await db.query("update profiles set role='admin' where id = any($1)", [[AD1, AD2]]);
  // self-made changes: only admins read them, nobody writes them but the server
  const seId = (await asService(() => db.query("insert into self_edits (by_user, target_type, target_id, field, before, after) values ($1,'coach',$1,'headline','\"เดิม\"'::jsonb,'\"ใหม่\"'::jsonb) returning id", [T]))).rows[0].id;
  await db.query("insert into coach_profiles (trainer_id, headline) values ($1,'ใหม่') on conflict (trainer_id) do update set headline='ใหม่'", [T]);
  ok((await asUser(AD1, () => db.query("select count(*)::int n from self_edits"))).rows[0].n >= 1 && (await asUser(T, () => db.query("select count(*)::int n from self_edits"))).rows[0].n === 0, "self-made changes: admins read, trainers don't");
  await expectError("…nobody writes them directly", () => asUser(T, () => db.query("insert into self_edits (by_user, target_type, target_id, field) values ($1,'coach',$1,'headline')", [T])));
  await expectError("a trainer still can't write the coach page directly (cover included)", () => asUser(T, () => db.query("update coach_profiles set cover_path='x/y.jpg' where trainer_id=$1", [T])));
  // the admin edits: password again first
  const edit = (who, table, id, patch, reason = "ลูกค้าแจ้งข้อมูลผิด เคส #1042") => asUser(who, () => db.query("select admin_edit($1,$2,$3,$4) r", [table, id, patch, reason])).then((r) => r.rows[0].r);
  await expectError("no edit before the password again", () => edit(AD1, "profiles", C2, { full_name: "Client Two Fixed" }));
  const stepUp = (who) => asService(() => db.query("insert into admin_stepups (admin_id, until) values ($1, now() + interval '10 minutes') on conflict (admin_id) do update set until = excluded.until", [who]));
  await stepUp(AD1);
  await expectError("a non-admin can't, even with a step-up row", async () => { await stepUp(T); return edit(T, "profiles", C2, { full_name: "x" }); });
  await expectError("a short reason is refused", () => edit(AD1, "profiles", C2, { full_name: "x" }, "สั้น"));
  await expectError("a column outside the list is refused", () => edit(AD1, "profiles", C2, { invite_code: "ABCDEF" }));
  await expectError("a table outside the list is refused", () => edit(AD1, "admin_audit", C2, { action: "x" }));
  const name0 = (await db.query("select full_name from profiles where id=$1", [C2])).rows[0].full_name;
  const r1 = await edit(AD1, "profiles", C2, { full_name: "Client Two Fixed" });
  ok(r1.status === "applied" && (await db.query("select full_name from profiles where id=$1", [C2])).rows[0].full_name === "Client Two Fixed", "a name: applied at once");
  const e1 = (await db.query("select * from admin_data_edits where id=$1", [r1.id])).rows[0];
  ok(e1.changes[0].before === name0 && e1.reason.startsWith("ลูกค้าแจ้ง"), "…the value before and the reason are kept");
  ok((await db.query("select count(*)::int n from admin_audit where action='data_edit' and detail->>'edit' = $1", [r1.id])).rows[0].n === 1, "…and audited");
  const back1 = (await asUser(AD1, () => db.query("select admin_revert_edit($1, 'แก้ผิดคน ย้อนค่าเดิม') r", [r1.id]))).rows[0].r;
  ok(back1.status === "applied" && (await db.query("select full_name from profiles where id=$1", [C2])).rows[0].full_name === name0 && (await db.query("select status from admin_data_edits where id=$1", [r1.id])).rows[0].status === "reverted", "put back");
  // a time sent as the browser writes it (…Z) is kept as the column holds it, so it can be put back
  const os1 = (await db.query("select id, starts_at from onsite_sessions limit 1")).rows[0];
  if (os1) {
    const iso = new Date(new Date(os1.starts_at).getTime() + 3600_000).toISOString();
    const rt = await edit(AD1, "onsite_sessions", os1.id, { starts_at: iso }, "ลูกค้าขอเลื่อนนัด เคส #1043");
    ok(rt.status === "applied" && new Date((await db.query("select starts_at from onsite_sessions where id=$1", [os1.id])).rows[0].starts_at).toISOString() === iso, "a time: applied");
    await expectError("…the same time again is no change", () => edit(AD1, "onsite_sessions", os1.id, { starts_at: iso.replace("Z", "+00:00") }, "กดซ้ำ เคส #1043 อีกรอบ"));
    const bt = (await asUser(AD1, () => db.query("select admin_revert_edit($1, 'เลื่อนผิดนัด ย้อนกลับ') r", [rt.id]))).rows[0].r;
    ok(bt.status === "applied" && new Date((await db.query("select starts_at from onsite_sessions where id=$1", [os1.id])).rows[0].starts_at).getTime() === new Date(os1.starts_at).getTime(), "…and put back");
  } else ok(false, "no onsite session in the test data");
  // money: a second admin
  const payId = (await db.query("select id, amount_satang from payments limit 1")).rows[0];
  const r2 = await edit(AD1, "payments", payId.id, { amount_satang: payId.amount_satang - 10000 }, "ยอดผิดจากธนาคาร เคส #2001");
  ok(r2.status === "pending" && Number((await db.query("select amount_satang from payments where id=$1", [payId.id])).rows[0].amount_satang) === Number(payId.amount_satang), "money: held, nothing changes yet");
  await expectError("…one held change per record", () => edit(AD1, "payments", payId.id, { status: "refunded" }, "อีกคำขอ เคส #2002"));
  await expectError("…the same admin can't approve it", () => asUser(AD1, () => db.query("select admin_decide_edit($1, true)", [r2.id])));
  await expectError("…the second admin types the password too", () => asUser(AD2, () => db.query("select admin_decide_edit($1, true)", [r2.id])));
  await stepUp(AD2);
  ok((await asUser(AD2, () => db.query("select admin_decide_edit($1, true) r", [r2.id]))).rows[0].r.status === "applied" && Number((await db.query("select amount_satang from payments where id=$1", [payId.id])).rows[0].amount_satang) === Number(payId.amount_satang) - 10000, "…approved by the second admin: applied");
  // a role: held; the record moves before approval → stale, nothing applied
  const r3 = await edit(AD1, "profiles", C2, { role: "trainer" }, "ทดสอบสิทธิ์ เคส #3003");
  ok(r3.status === "pending", "a role: held");
  const r4 = await edit(AD1, "profiles", C2, { phone: "0812345678" }, "ลูกค้าให้เบอร์ใหม่ เคส #3004").catch((e) => ({ error: e.message }));
  ok(!!r4.error, "…while it waits, other changes to the record wait too");
  ok((await asUser(AD1, () => db.query("select admin_withdraw_edit($1) w", [r3.id]))).rows[0].w === true, "the asker withdraws it");
  const r5 = await edit(AD1, "profiles", C2, { role: "trainer" }, "ทดสอบสิทธิ์ เคส #3005");
  await db.query("update profiles set role='admin' where id=$1", [C2]);
  ok((await asUser(AD2, () => db.query("select admin_decide_edit($1, true) r", [r5.id]))).rows[0].r.status === "stale" && (await db.query("select role from profiles where id=$1", [C2])).rows[0].role === "admin", "the data moved meanwhile: not applied");
  await db.query("update profiles set role='client', full_name=$2 where id=$1", [C2, name0]);
  // the login e-mail: held, the server applies it with the auth API after approval
  const r6 = await edit(AD1, "auth_email", C2, { email: "client2.new@x.com" }, "ลูกค้าขอเปลี่ยนอีเมล เคส #4001");
  ok(r6.status === "pending", "the login e-mail: held for a second admin");
  const d6 = (await asUser(AD2, () => db.query("select admin_decide_edit($1, true) r", [r6.id]))).rows[0].r;
  ok(d6.status === "applied" && d6.email === "client2.new@x.com" && (await db.query("select email from auth.users where id=$1", [C2])).rows[0].email === "c2@x.com", "…approved: handed to the server (not written here)");
  // a trainer's own change put back
  await asUser(AD1, () => db.query("select admin_revert_self_edit($1, 'คำโปรยผิดกฎ ย้อนคืน')", [seId]));
  ok((await db.query("select headline from coach_profiles where trainer_id=$1", [T])).rows[0].headline === "เดิม" && !!(await db.query("select reverted_at from self_edits where id=$1", [seId])).rows[0].reverted_at, "a trainer's own change put back by the team");
  await expectError("a trainer can't call it", () => asUser(T, () => db.query("select admin_revert_self_edit($1, 'xxxxxxxxxxxx')", [seId])));
  await expectError("users can't read a row through the inner function", () => asUser(AD1, () => db.query("select admin_row('profiles', $1)", [C2])));
  await asService(() => db.query("update admin_stepups set until = now() - interval '1 minute' where admin_id=$1", [AD1]));
  await expectError("the 10 minutes end", () => edit(AD1, "profiles", C2, { full_name: "Late" }));
  // one admin only: nobody to approve, so money, a role and the login e-mail apply at once too
  await stepUp(AD1);
  const others = (await db.query("select id from profiles where role='admin' and id <> $1 and suspended_at is null", [AD1])).rows.map((r) => r.id);
  await db.query("update profiles set suspended_at = now() where id = any($1)", [others]);
  const pay1 = (await db.query("select id, amount_satang from payments limit 1")).rows[0];
  const s1 = await edit(AD1, "payments", pay1.id, { amount_satang: pay1.amount_satang + 5000 }, "ยอดผิด แอดมินคนเดียว เคส #5001");
  ok(s1.status === "applied" && Number((await db.query("select amount_satang from payments where id=$1", [pay1.id])).rows[0].amount_satang) === Number(pay1.amount_satang) + 5000, "one admin: money applies at once");
  const s2 = await edit(AD1, "auth_email", C2, { email: "client2.solo@x.com" }, "ลูกค้าขอเปลี่ยนอีเมล เคส #5002");
  ok(s2.status === "applied" && s2.email === "client2.solo@x.com" && s2.row_id === C2, "one admin: the login e-mail is handed to the server at once");
  ok((await asUser(AD1, () => db.query("select admin_revert_edit($1, 'ย้อนยอดเงิน เคส #5001') r", [s1.id]))).rows[0].r.status === "applied", "…and put back at once");
  await expectError("users can't ask how many admins there are", () => asUser(AD1, () => db.query("select admin_two_needed()")));
  // a second admin comes back: the rule is on again by itself
  await db.query("update profiles set suspended_at = null where id = any($1)", [others]);
  const s3 = await edit(AD1, "payments", pay1.id, { amount_satang: pay1.amount_satang + 1 }, "ทดสอบสองคน เคส #5003");
  ok(s3.status === "pending", "two admins again: money waits for the second one");
  await asUser(AD1, () => db.query("select admin_withdraw_edit($1)", [s3.id]));
  }
  // ================= 20261209000000_move_session.sql =================
  {
    await db.query(fs.readFileSync(path.join(root, "migrations/20261209000000_move_session.sql"), "utf8"));
    await db.query(fs.readFileSync(path.join(root, "migrations/20261209000000_move_session.sql"), "utf8"));
    const mvK = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',2,200000,0,200000,'mock') returning id", [C2, T, g1]))).rows[0].id;
    await asService(() => db.query("update session_packs set status='paid', paid_at=now(), fee_pct=17, hold_days=7, gym_fee_pct=15, gym_hold_days=3, expires_on=(now() at time zone 'Asia/Bangkok')::date + 40 where id=$1", [mvK]));
    const mv1 = (await asService(() => db.query(`select book_session($1, ${mDay(20, 8)}, $2) id`, [mvK, C2]))).rows[0].id;
    await asService(() => db.query(`select book_session($1, ${mDay(22, 8)}, $2) id`, [mvK, C2])); // the pack is now fully booked
    const moved = (await asService(() => db.query(`select move_session($1, ${mDay(21, 8)}, $2) id`, [mv1, C2]))).rows[0].id;
    const st = (await db.query("select id, status from onsite_sessions where id = any($1)", [[mv1, moved]])).rows;
    ok(moved && moved !== mv1 && st.find((r) => r.id === mv1)?.status === "canceled" && st.find((r) => r.id === moved)?.status === "booked", "a fully booked pack: the session moves in one step");
    await expectError("…a time that clashes changes nothing", () => asService(() => db.query(`select move_session($1, ${mDay(22, 8)}, $2)`, [moved, C2])));
    ok((await db.query("select status from onsite_sessions where id=$1", [moved])).rows[0].status === "booked", "…the session is still booked");
    await expectError("…only the client's own", () => asService(() => db.query(`select move_session($1, ${mDay(25, 8)}, $2)`, [moved, T])));
    const soon = (await asService(() => db.query(`select book_session($1, now() + interval '5 hours', $2) id`, [ke, C2]).catch(() => ({ rows: [{}] })))).rows[0].id;
    if (soon) await expectError("…not within 12 hours", () => asService(() => db.query(`select move_session($1, ${mDay(26, 8)}, $2)`, [soon, C2])));
    await expectError("users can't call it", () => asUser(C2, () => db.query(`select move_session($1, ${mDay(27, 8)}, $2)`, [moved, C2])));
  }
  // ================= 20261209010000_care_tools.sql =================
  {
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261209010000_care_tools.sql"), "utf8"));
    ok(true, "care tools migration applies (twice)");
    const CC = await mk("cc@x.com", { full_name: "Client Care" });
    const ccK = (await asService(() => db.query("insert into session_packs (client_id, trainer_id, gym_id, kind, sessions, price_satang, venue_fee_satang, total_satang, provider) values ($1,$2,$3,'pack',5,400000,0,400000,'mock') returning id", [CC, T, g1]))).rows[0].id;
    await asService(() => db.query("update session_packs set status='paid', paid_at=now(), fee_pct=17, hold_days=7, gym_fee_pct=15, gym_hold_days=3, expires_on=(now() at time zone 'Asia/Bangkok')::date + 40 where id=$1", [ccK]));
    const ccS = (await asService(() => db.query(`select book_session($1, ${mDay(33, 8)}, $2) id`, [ccK, CC]))).rows[0].id;
    // 1) chat at the gym: CC has paid packs with T
    const th = (await asUser(CC, () => db.query("select open_gym_thread($1) id", [T]))).rows[0].id;
    ok(th && (await asUser(T, () => db.query("select open_gym_thread($1) id", [CC]))).rows[0].id === th, "client and trainer at the gym share one thread");
    await expectError("…nobody without a pack between them", () => asUser(AD1, () => db.query("select open_gym_thread($1)", [T])));
    await asUser(CC, () => db.query("insert into gym_messages (thread_id, sender_id, body) values ($1,$2,'โค้ชครับ พรุ่งนี้ขอเลื่อนเป็น 19:00 ได้ไหม')", [th, CC]));
    ok((await asUser(T, () => db.query("select count(*)::int n from gym_messages where thread_id=$1", [th]))).rows[0].n === 1, "the trainer reads it");
    ok((await asUser(C1, () => db.query("select count(*)::int n from gym_messages"))).rows[0].n === 0 && (await asUser(C1, () => db.query("select count(*)::int n from gym_threads"))).rows[0].n === 0, "…nobody else");
    await expectError("…can't write as someone else", () => asUser(T, () => db.query("insert into gym_messages (thread_id, sender_id, body) values ($1,$2,'x')", [th, CC])));
    await expectError("…a picture only in the thread's folder", () => asUser(CC, () => db.query("insert into gym_messages (thread_id, sender_id, image_path) values ($1,$2,'other/x.jpg')", [th, CC])));
    await asUser(T, () => db.query("update gym_messages set read_at=now() where thread_id=$1 and sender_id<>$2", [th, T]));
    ok((await db.query("select read_at from gym_messages where thread_id=$1", [th])).rows[0].read_at, "the trainer marks it read");
    await expectError("…but can't change the words", () => asUser(T, () => db.query("update gym_messages set body='แก้' where thread_id=$1", [th])));
    await expectError("nobody makes a thread directly", () => asUser(CC, () => db.query("insert into gym_threads (client_id, trainer_id) values ($1,$2)", [CC, AD1])));
    await db.query("update session_packs set expires_on = current_date - 40 where client_id=$1 and trainer_id=$2 and status='paid'", [CC, T]);
    await expectError("30 days after the last pack ends: read only", () => asUser(CC, () => db.query("insert into gym_messages (thread_id, sender_id, body) values ($1,$2,'ยังอยู่ไหม')", [th, CC])));
    ok((await asUser(CC, () => db.query("select count(*)::int n from gym_messages where thread_id=$1", [th]))).rows[0].n === 1, "…the history stays");
    await db.query("update session_packs set expires_on = current_date + 40 where id=$1", [ccK]);
    // 2) reminders: own settings only; phones and LINE are written by the server
    await asUser(CC, () => db.query("insert into notify_prefs (user_id, two_hours) values ($1, false)", [CC]));
    ok((await asUser(CC, () => db.query("select two_hours from notify_prefs"))).rows[0]?.two_hours === false && (await asUser(T, () => db.query("select count(*)::int n from notify_prefs"))).rows[0].n === 0, "reminder settings: own");
    await expectError("…not someone else's", () => asUser(T, () => db.query("insert into notify_prefs (user_id) values ($1)", [CC])));
    await expectError("a phone is added by the server only", () => asUser(CC, () => db.query("insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1,'https://push.example/x','k','a')", [CC])));
    await expectError("LINE is linked by the server only", () => asUser(CC, () => db.query("insert into line_links (user_id, line_user_id) values ($1, 'U0123456789abcdef0123456789abcdef')", [CC])));
    // 3) weekly bookings: written by the server, read by the client and the pack's trainer
    const anyPack = ccK;
    await expectError("the client can't write a weekly booking directly", () => asUser(CC, () => db.query(`insert into standing_bookings (pack_id, client_id, picks) values ($1,$2,'[{"dow":1,"time":"18:00"}]')`, [anyPack, CC])));
    await asService(() => db.query(`insert into standing_bookings (pack_id, client_id, picks) values ($1,$2,'[{"dow":1,"time":"18:00"}]')`, [anyPack, CC]));
    ok((await asUser(CC, () => db.query("select count(*)::int n from standing_bookings"))).rows[0].n === 1 && (await asUser(T, () => db.query("select count(*)::int n from standing_bookings"))).rows[0].n === 1 && (await asUser(C1, () => db.query("select count(*)::int n from standing_bookings"))).rows[0].n === 0, "…the client and the trainer read it");
    await expectError("…one active rule per pack", () => asService(() => db.query(`insert into standing_bookings (pack_id, client_id, picks) values ($1,$2,'[{"dow":2,"time":"18:00"}]')`, [anyPack, CC])));
    // 4) the session log is a list
    const anySession = ccS;
    await expectError("a session log must be a list", () => db.query(`update onsite_sessions set log='{"x":1}' where id=$1`, [anySession]));
    await db.query(`update onsite_sessions set log='[{"name":"Back Squat","sets":[{"kg":60,"reps":10}]}]' where id=$1`, [anySession]);
    ok((await asUser(CC, () => db.query("select log from onsite_sessions where id=$1", [anySession]))).rows[0].log[0].name === "Back Squat", "the client reads the log of their session");
  }
  // ================= 20261210000000_wellness.sql =================
  {
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261210000000_wellness.sql"), "utf8"));
    ok(true, "wellness migration applies (twice)");
    const WO = await mk("physio-owner@x.com", { full_name: "Physio Owner" });
    const WC = await mk("wclient@x.com", { full_name: "Wellness Client" });
    const wp = (await asService(() => db.query("insert into wellness_providers (kind, name, venues, licence_no, owner_id, fee_pct, status) values ('physio','ฟิซิโอพลัส','{clinic}','PT-12345',$1,10,'active') returning id", [WO]))).rows[0].id;
    const ws = (await asService(() => db.query("insert into wellness_services (provider_id, name, minutes, price_satang) values ($1,'ประเมินครั้งแรก',60,120000) returning id", [wp]))).rows[0].id;
    for (let dow = 1; dow <= 7; dow++) await asService(() => db.query("insert into wellness_hours (provider_id, dow, start_min, end_min) values ($1,$2,480,1260)", [wp, dow]));
    const wAt = (n, h = 10) => `(date_trunc('day', now() at time zone 'Asia/Bangkok') + interval '${n} days' + interval '${h} hours') at time zone 'Asia/Bangkok'`;
    const bookW = (who, n, h, share = true) => asService(() => db.query(`select book_wellness($1, ${wAt(n, h)}, $2, 'ปวดหลัง', $3) id`, [ws, who, share]));
    await expectError("switched off: nothing to book", () => bookW(WC, 2, 10));
    await db.query("update feature_switches set enabled=true where key='wellness_physio'");
    await expectError("…a licence not checked yet: hidden", () => bookW(WC, 2, 10));
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_providers"))).rows[0].n === 0, "…clients don't see it");
    ok((await asUser(WO, () => db.query("select count(*)::int n from wellness_providers"))).rows[0].n === 1, "…its owner does");
    await db.query("update wellness_providers set licence_verified_at=now(), licence_expires=current_date + 300 where id=$1", [wp]);
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_providers"))).rows[0].n === 1 && (await asUser(WC, () => db.query("select count(*)::int n from wellness_services"))).rows[0].n === 1, "licence checked: clients see it and its services");
    const wb = (await bookW(WC, 2, 10)).rows[0].id;
    const row = (await db.query("select price_satang, fee_pct, share_health from wellness_bookings where id=$1", [wb])).rows[0];
    ok(row.price_satang === 120000 && row.fee_pct === 10 && row.share_health === true, "booked: price and fee kept, health shared");
    await expectError("the same time twice", () => bookW(C1, 2, 10));
    await expectError("…overlapping", () => bookW(C1, 2, 10.5));
    ok((await bookW(C1, 2, 11)).rows[0].id, "right after: fine");
    await expectError("outside the hours", () => bookW(WC, 3, 22));
    await expectError("too soon", () => asService(() => db.query("select book_wellness($1, now() + interval '20 minutes', $2, null, false)", [ws, WC])));
    await expectError("not on the half hour", () => bookW(WC, 4, 10.25));
    await expectError("users can't book directly", () => asUser(WC, () => db.query(`select book_wellness($1, ${wAt(5, 10)}, $2, null, false)`, [ws, WC])));
    ok((await asUser(WO, () => db.query("select count(*)::int n from wellness_bookings"))).rows[0].n === 2 && (await asUser(WC, () => db.query("select count(*)::int n from wellness_bookings"))).rows[0].n === 1 && (await asUser(T, () => db.query("select count(*)::int n from wellness_bookings"))).rows[0].n === 0, "bookings: the client and the provider only");
    await expectError("nobody writes bookings directly", () => asUser(WO, () => db.query("update wellness_bookings set status='done' where id=$1", [wb])));
    await expectError("…nor providers", () => asUser(WO, () => db.query("update wellness_providers set fee_pct=0 where id=$1", [wp])));
    await db.query("update wellness_providers set licence_expires=current_date - 1 where id=$1", [wp]);
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_providers"))).rows[0].n === 0, "licence ran out: hidden");
    const wy = (await asService(() => db.query("insert into wellness_providers (kind, name, venues, status) values ('yoga','ครูฝน','{studio}','active') returning id"))).rows[0].id;
    await db.query("update feature_switches set enabled=true where key='wellness_yoga'");
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_providers where id=$1", [wy]))).rows[0].n === 1, "yoga without a certificate may be shown");
    const yS = (await asService(() => db.query("insert into wellness_services (provider_id, name, minutes, price_satang) values ($1,'โยคะ',60,60000) returning id", [wy]))).rows[0].id;
    await asService(() => db.query("insert into wellness_hours (provider_id, dow, start_min, end_min) select $1, g, 420, 1200 from generate_series(1,7) g", [wy]));
    const yb = (await asService(() => db.query(`select book_wellness($1, ${wAt(6, 9)}, $2, null, true) id`, [yS, WC]))).rows[0].id;
    ok((await db.query("select share_health from wellness_bookings where id=$1", [yb])).rows[0].share_health === false, "…and no health sharing with yoga");
    // where each kind works: no massage at home
    await expectError("massage at home is refused", () => asService(() => db.query("insert into wellness_providers (kind, name, venues) values ('massage','นวดถึงบ้าน','{shop,home}')")));
    ok((await asService(() => db.query("insert into wellness_providers (kind, name, venues) values ('massage','นวดที่ร้าน','{shop}') returning id"))).rows[0].id, "…at the shop: fine");
    // the provider's own record: never readable by the client (nor by the provider directly: the server reads it)
    await db.query("update wellness_bookings set private_note='SOAP: knee valgus R' where id=$1", [wb]);
    await expectError("the client can't read the provider's record", () => asUser(WC, () => db.query("select private_note from wellness_bookings where id=$1", [wb])));
    ok((await asUser(WC, () => db.query("select provider_note, status from wellness_bookings where id=$1", [wb]))).rows.length === 1, "…but reads the rest of the booking");
    // ส่งต่อ: trainer T sends WC to the physio; the provider sees it only after the client agrees
    await db.query("update wellness_providers set licence_expires=current_date + 300 where id=$1", [wp]);
    const rf = (await asService(() => db.query("insert into wellness_referrals (client_id, from_id, provider_id, reason, share_health) values ($1,$2,$3,'เข่าขวาเจ็บตอนสควอทลึก',true) returning id", [WC, T, wp]))).rows[0].id;
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_referrals"))).rows[0].n === 1 && (await asUser(T, () => db.query("select count(*)::int n from wellness_referrals"))).rows[0].n === 1, "the client and the trainer see the referral");
    ok((await asUser(WO, () => db.query("select count(*)::int n from wellness_referrals"))).rows[0].n === 0, "…the provider not until the client agrees");
    await expectError("one open referral per client and provider", () => asService(() => db.query("insert into wellness_referrals (client_id, from_id, provider_id, reason) values ($1,$2,$3,'อีกครั้งหนึ่ง')", [WC, T, wp])));
    await asService(() => db.query("update wellness_referrals set status='sent', decided_at=now() where id=$1", [rf]));
    ok((await asUser(WO, () => db.query("select count(*)::int n from wellness_referrals"))).rows[0].n === 1, "…agreed: the provider sees it");
    await expectError("an answer goes with the answered status", () => asService(() => db.query("update wellness_referrals set status='answered' where id=$1", [rf])));
    await asService(() => db.query("update wellness_referrals set status='answered', answer='limits', answer_note='งดสควอทลึก 2 สัปดาห์', answered_at=now() where id=$1", [rf]));
    await expectError("nobody writes referrals directly", () => asUser(T, () => db.query("update wellness_referrals set status='closed' where id=$1", [rf])));
    ok((await asUser(C1, () => db.query("select count(*)::int n from wellness_referrals"))).rows[0].n === 0, "…nobody else sees it");

    // ================= 20261211000000_wellness_billing.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261211000000_wellness_billing.sql"), "utf8"));
    ok(true, "wellness billing migration applies (twice)");
    const lastMonth = "(date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '10 days') at time zone 'Asia/Bangkok'";
    const twoAgo = "(date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '40 days') at time zone 'Asia/Bangkok'";
    const visit = (at, price, fee, status = "done") => asService(() => db.query(`insert into wellness_bookings (provider_id, service_id, client_id, starts_at, minutes, price_satang, fee_pct, status) values ($1,$2,$3,${at},60,$4,$5,$6) returning id`, [wp, ws, WC, price, fee, status]));
    const v1 = (await visit(lastMonth, 120000, 10)).rows[0].id;
    await visit(lastMonth, 90000, 15);
    await visit(lastMonth, 90000, 15, "canceled");
    await visit(twoAgo, 50000, 10);   // closed late: lands on the next invoice
    const month = "(date_trunc('month', now() at time zone 'Asia/Bangkok') - interval '1 day')::date";
    await expectError("this month can't be billed before it ends", () => asService(() => db.query("select issue_wellness_invoice($1, (now() at time zone 'Asia/Bangkok')::date, null)", [wp])));
    await expectError("an admin's browser can't issue invoices", () => asUser(WO, () => db.query(`select issue_wellness_invoice($1, ${month}, null)`, [wp])));
    const inv = (await asService(() => db.query(`select issue_wellness_invoice($1, ${month}, null) id`, [wp]))).rows[0].id;
    const iv = (await db.query("select * from wellness_invoices where id=$1", [inv])).rows[0];
    ok(iv.visits === 3 && Number(iv.sales_satang) === 260000 && Number(iv.fee_satang) === 12000 + 13500 + 5000 && /^WL-\d{6}-0001$/.test(iv.no), `invoice: done visits up to the month's end, fee ${iv.fee_satang}, ${iv.no}`);
    ok((await db.query("select count(*)::int n from wellness_bookings where invoice_id=$1", [inv])).rows[0].n === 3, "…and its visits are locked to it");
    await expectError("nothing left to bill that month", () => asService(() => db.query(`select issue_wellness_invoice($1, ${month}, null)`, [wp])));
    await expectError("a billed visit can't change", () => asService(() => db.query("update wellness_bookings set status='no_show' where id=$1", [v1])));
    await asService(() => db.query("update wellness_bookings set private_note='ok' where id=$1", [v1]));
    ok(true, "…its notes still can");
    await expectError("an invoice's numbers can't change", () => asService(() => db.query("update wellness_invoices set fee_satang=1 where id=$1", [inv])));
    ok((await asUser(WO, () => db.query("select count(*)::int n from wellness_invoices"))).rows[0].n === 1, "the shop reads its invoice");
    ok((await asUser(WC, () => db.query("select count(*)::int n from wellness_invoices"))).rows[0].n === 0, "…clients don't");
    await expectError("nobody writes invoices from a browser", () => asUser(WO, () => db.query("update wellness_invoices set status='paid', paid_at=now() where id=$1", [inv])));
    await expectError("void needs a reason", () => asService(() => db.query("select void_wellness_invoice($1, '')", [inv])));
    await asService(() => db.query("select void_wellness_invoice($1, 'ราคาผิด 1 นัด')", [inv]));
    ok((await db.query("select count(*)::int n from wellness_bookings where invoice_id is not null")).rows[0].n === 0, "void: the visits go back to unbilled");
    await asService(() => db.query("update wellness_bookings set price_satang=100000 where id=$1", [v1]));
    const inv2 = (await asService(() => db.query(`select issue_wellness_invoice($1, ${month}, null) id`, [wp]))).rows[0].id;
    const iv2 = (await db.query("select no, fee_satang from wellness_invoices where id=$1", [inv2])).rows[0];
    ok(/-0002$/.test(iv2.no) && Number(iv2.fee_satang) === 10000 + 13500 + 5000, `issued again with the fix (${iv2.no})`);
    await asService(() => db.query("update wellness_invoices set status='paid', paid_at=now(), paid_ref='KBank 1234' where id=$1", [inv2]));
    await expectError("a paid invoice can't be voided", () => asService(() => db.query("select void_wellness_invoice($1, 'ลองยกเลิก')", [inv2])));
    await expectError("…nor go back to unpaid", () => asService(() => db.query("update wellness_invoices set status='issued', paid_at=null where id=$1", [inv2])));

    // ================= 20261212000000_ai_images.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261212000000_ai_images.sql"), "utf8"));
    ok(true, "ai images migration applies (twice)");
    const aiId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    await asService(() => db.query("insert into ai_images (id, kind, prompt, model, size, quality, path, created_by) values ($1,'generate','ไอคอนดัมเบล 3D','gpt-image-2.5-sunburst','1024x1024','medium',$2,$3)", [aiId, `drafts/${aiId}.webp`, A]));
    await expectError("a browser can't read the library (the server reads it)", () => asUser(A, () => db.query("select * from ai_images")));
    await expectError("…nor write to it", () => asUser(A, () => db.query("update ai_images set status='approved' where id=$1", [aiId])));
    await expectError("a draft can't go in the app", () => asService(() => db.query("insert into ai_image_slots (slot, image_id, public_path) values ('home.banner',$1,$2)", [aiId, `approved/${aiId}.webp`])));
    await expectError("approved needs its public file", () => asService(() => db.query("update ai_images set status='approved', decided_at=now() where id=$1", [aiId])));
    await asService(() => db.query("update ai_images set status='approved', public_path=$2, decided_at=now(), decided_by=$3 where id=$1", [aiId, `approved/${aiId}.webp`, A]));
    await asService(() => db.query("insert into ai_image_slots (slot, image_id, public_path, alt) values ('home.service.online',$1,'approved/00000000-0000-4000-8000-000000000000.webp','ไอคอน')", [aiId]));
    ok((await db.query("select public_path from ai_image_slots where slot='home.service.online'")).rows[0].public_path === `approved/${aiId}.webp`, "approved: in the app, with its own file (not one passed in)");
    ok((await asUser(C1, () => db.query("select slot, public_path, alt from ai_image_slots"))).rows.length === 1, "signed-in users read which picture is where");
    const anonSlots = await (async () => { await db.query("begin"); try { await db.query("set local role anon"); const r = await db.query("select slot from ai_image_slots"); await db.query("commit"); return r; } catch (e) { await db.query("rollback"); throw e; } })();
    ok(anonSlots.rows.length === 1, "…and so do signed-out visitors (the login page)");
    await expectError("…but can't change them", () => asUser(A, () => db.query("delete from ai_image_slots")));
    await expectError("a bad slot name", () => asService(() => db.query("insert into ai_image_slots (slot, image_id, public_path) values ('Home Banner!',$1,'x')", [aiId])));
    await expectError("a picture in use can't be archived", () => asService(() => db.query("update ai_images set status='archived' where id=$1", [aiId])));
    await expectError("…nor deleted", () => asService(() => db.query("delete from ai_images where id=$1", [aiId])));
    await expectError("how it was made is kept", () => asService(() => db.query("update ai_images set prompt='อย่างอื่น' where id=$1", [aiId])));
    await asService(() => db.query("delete from ai_image_slots where image_id=$1", [aiId]));
    await asService(() => db.query("update ai_images set status='archived' where id=$1", [aiId]));
    ok(true, "out of the app: it can be archived");
    await expectError("a path outside drafts/ is refused", () => asService(() => db.query("insert into ai_images (kind, prompt, model, size, quality, path) values ('generate','abc','m','1024x1024','low','../x.webp')")));
    // reference pictures: only an admin, only into their own folder
    await asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('ai-drafts', $1)", [`refs/${A}/1-ab.png`]));
    ok(true, "the admin uploads a reference picture to their folder");
    await expectError("…not into another admin's folder", () => asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('ai-drafts', $1)", [`refs/${C1}/1-ab.png`])));
    await expectError("…nor outside refs/ (drafts are the server's)", () => asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('ai-drafts', $1)", [`drafts/${aiId}.webp`])));
    await expectError("a client can't upload there", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('ai-drafts', $1)", [`refs/${C1}/1-ab.png`])));
    await expectError("…nor into the public bucket", () => asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('ai-assets', $1)", [`approved/${aiId}.webp`])));

    // ================= check_migrations.sql (README 6.57): tells which files a database has had =================
    {
      const chk = fs.readFileSync(path.join(root, "check_migrations.sql"), "utf8");
      const rows = (await db.query(chk)).rows;
      const files = fs.readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
      ok(rows.length === files.length && rows.every((r, i) => r.migration === files[i]), "check_migrations lists every migration file, in order");
      const pending = rows.filter((r) => !r.applied).map((r) => r.migration);
      ok(JSON.stringify(pending) === JSON.stringify(["20261213000000_gym_bank_review.sql", "20261214000000_pictures.sql", "20261215000000_ad_graphics.sql", "20261216000000_session_prep.sql", "20261217000000_home_groups.sql", "20261218000000_bank_transfer.sql", "20261219000000_trainer_paperwork.sql", "20261220000000_trainer_v2_p0.sql", "20261221000000_trainer_v2_hybrid.sql", "20261222000000_own_members_launch.sql", "20261223000000_trainer_signs.sql"]), `check_migrations: pending = ${pending.join(", ") || "none"}`);
    }
    // ================= 20261213000000_gym_bank_review.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261213000000_gym_bank_review.sql"), "utf8"));
    ok(true, "gym bank review migration applies (twice)");
    await expectError("a gym owner can't write a request from the browser (the server does)", () => asUser(GO, () => db.query("insert into gym_bank_requests (gym_id, bank_code, account_last4, holder_name) values ($1,'kbank','1234','FitHub Co')", [g1])));
    const gbr = (await asService(() => db.query("insert into gym_bank_requests (gym_id, bank_code, account_last4, holder_name, account_enc, bank_book_path, requested_by) values ($1,'scb','4321','FitHub Co','enc',$2,$3) returning id", [g1, `${GO}/book.jpg`, GO]))).rows[0].id;
    await expectError("one request waiting per gym", () => asService(() => db.query("insert into gym_bank_requests (gym_id, bank_code, account_last4, holder_name) values ($1,'kbank','1111','FitHub Co')", [g1])));
    ok((await asUser(GO, () => db.query("select id, status, account_last4 from gym_bank_requests"))).rows.length === 1, "the owner sees the gym's request");
    await expectError("…but not the sealed number", () => asUser(GO, () => db.query("select account_enc from gym_bank_requests")));
    ok((await asUser(C1, () => db.query("select id from gym_bank_requests"))).rows.length === 0, "a client sees none");
    await expectError("the owner can't approve it", () => asUser(GO, () => db.query("update gym_bank_requests set status='approved' where id=$1", [gbr])));
    await expectError("a bad book path is refused", () => asService(() => db.query("update gym_bank_requests set bank_book_path='../x.jpg' where id=$1", [gbr])));
    // the bank book picture: the owner into their own folder of kyc-docs; no one else
    await asUser(GO, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${GO}/book.jpg`]));
    ok(true, "a gym owner uploads the bank book page to their own folder");
    await expectError("…not into someone else's folder", () => asUser(GO, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${C1}/book.jpg`])));
    await expectError("a client who isn't a gym owner can't upload there", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${C1}/book.jpg`])));
    await expectError("suspended front desk staff can't either", () => asUser(GS, () => db.query("insert into storage.objects (bucket_id, name) values ('kyc-docs', $1)", [`${GS}/book.jpg`])));

    // ================= 20261214000000_pictures.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261214000000_pictures.sql"), "utf8"));
    ok(true, "pictures migration applies (twice)");
    await asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${C1}/1-ab.webp`]));
    ok(true, "anyone signed in uploads their own profile picture");
    await expectError("…not into someone else's folder", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${C2}/1-ab.webp`])));
    await expectError("…nor with an odd name", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${C1}/../x.webp`])));
    await asUser(C1, () => db.query("update profiles set avatar_url=$2 where id=$1", [C1, `${C1}/1-ab.webp`]));
    ok((await db.query("select avatar_url from profiles where id=$1", [C1])).rows[0].avatar_url === `${C1}/1-ab.webp`, "the profile points at it");
    await expectError("a profile can't point at another address", () => asUser(C1, () => db.query("update profiles set avatar_url='https://evil.example/x.png' where id=$1", [C1])));
    await expectError("…nor at someone else's picture", () => asUser(C1, () => db.query("update profiles set avatar_url=$2 where id=$1", [C1, `${C2}/1-ab.webp`])));
    await asUser(C1, () => db.query("delete from storage.objects where bucket_id='avatars' and name=$1", [`${C1}/1-ab.webp`]));
    ok(true, "the owner removes their old picture");
    // the admin's graphics for the home cards
    await asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('promo', 'ads/1-ab.webp'), ('promo', 'sponsors/1-ab.webp')"));
    ok(true, "the admin uploads ad and sponsor graphics");
    await expectError("a trainer can't (even for their own ad)", () => asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('promo', 'ads/2-ab.webp')")));
    await expectError("an ad's picture lives under ads/", () => asService(() => db.query("update ads set image_path='campaigns/x.webp'")));
    await expectError("a sponsor's under sponsors/", () => asService(() => db.query("update promo_partners set sponsor_path='../x.webp'")));

    // ================= 20261215000000_ad_graphics.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261215000000_ad_graphics.sql"), "utf8"));
    ok(true, "ad graphics migration applies (twice)");
    const adId = (await asService(() => db.query("insert into ads (trainer_id, placement, headline, cta, daily_satang, days, amount_satang) values ($1,'home','เทรนกับโค้ชที','ดูโปรไฟล์',10000,3,30000) returning id", [T]))).rows[0].id;
    await asService(() => db.query("update ads set image_pending=$2, image_by=$3, image_sent_at=now() where id=$1", [adId, `${T}/1-ab.webp`, T]));
    ok(true, "an owner's graphic waits in their own staging folder");
    await expectError("…never someone else's file", () => asService(() => db.query("update ads set image_pending=$2, image_by=$3 where id=$1", [adId, `${C1}/1-ab.webp`, T])));
    await expectError("…nor without who sent it", () => asService(() => db.query("update ads set image_pending=$2, image_by=null where id=$1", [adId, `${T}/1-ab.webp`])));
    await expectError("the owner can't approve it from the browser", () => asUser(T, () => db.query("update ads set image_path='ads/x.webp', image_pending=null where id=$1", [adId])));
    ok((await asUser(T, () => db.query("select image_sent_at, image_note from ads where id=$1", [adId]))).rows.length === 1, "the owner reads whether it is waiting / why it was turned down");
    await expectError("…but not the staged path", () => asUser(T, () => db.query("select image_pending from ads where id=$1", [adId])));
    await asUser(T, () => db.query("insert into storage.objects (bucket_id, name) values ('pic-staging', $1)", [`${T}/2-ab.webp`]));
    ok(true, "the owner uploads the graphic to their private staging folder");
    // ================= 20261216000000_session_prep.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261216000000_session_prep.sql"), "utf8"));
    ok(true, "session prep migration applies (twice)");
    {
      const sid = (await db.query("select id from onsite_sessions order by starts_at limit 1")).rows[0].id;
      await asService(() => db.query("update onsite_sessions set prep_extra=$2, prep_done=$3 where id=$1", [sid, ["งดกาแฟก่อนวัดผล", "เสื่อโยคะ"], ["ขวดน้ำ"]]));
      ok(true, "the server saves a session's asks and the client's ticks");
      await expectError("no more than 6 asks for one session", () => asService(() => db.query("update onsite_sessions set prep_extra=$2 where id=$1", [sid, ["a", "b", "c", "d", "e", "f", "g"]])));
      await expectError("…no empty item", () => asService(() => db.query("update onsite_sessions set prep_extra=$2 where id=$1", [sid, ["  "]])));
      await expectError("…no item over 60 characters", () => asService(() => db.query("update onsite_sessions set prep_done=$2 where id=$1", [sid, ["ก".repeat(61)]])));
      await asService(() => db.query("update onsite_profiles set prep=$2 where trainer_id=$1", [T, ["ชุดออกกำลังกาย", "ขวดน้ำ"]]));
      await asService(() => db.query("update onsite_profiles set prep=null where trainer_id=$1", [T]));
      ok(true, "the trainer's own list for every session (null = the app's list)");
      await expectError("…no more than 10 items", () => asService(() => db.query("update onsite_profiles set prep=$2 where trainer_id=$1", [T, Array.from({ length: 11 }, (_, i) => `x${i}`)])));
      await expectError("the client can't write ticks from the browser", () => asUser(C1, () => db.query("update onsite_sessions set prep_done='{}' where id=$1", [sid])));
      await expectError("…nor read the columns directly (the app's server shows them)", () => asUser(C1, () => db.query("select prep_extra from onsite_sessions where id=$1", [sid])));
    }
    // ================= 20261217000000_home_groups.sql =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261217000000_home_groups.sql"), "utf8"));
    ok((await db.query("select enabled from feature_switches where key='home_groups'")).rows[0]?.enabled === false, "home menu switch added, off (one grid)");
    await expectError("still no unknown switch keys", () => db.query("insert into feature_switches (key, enabled) values ('nope', true)"));
    // ================= 20261218000000_bank_transfer.sql (README 6.63) =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261218000000_bank_transfer.sql"), "utf8"));
    {
      const acc = (await db.query("select bank, account_no, account_name, qr_payload from transfer_account where id=1")).rows[0];
      ok(acc?.account_no === "0078484268" && acc?.bank === "ธนาคารกสิกรไทย" && acc?.qr_payload?.startsWith("000201"), "transfer account seeded once (runs twice)");
      ok((await asUser(C1, () => db.query("select account_no from transfer_account"))).rows.length === 1, "a signed-in user reads the account to pay to");
      await expectError("…but can't change it", () => asUser(A, () => db.query("update transfer_account set account_no='1111111111' where id=1")));
      await expectError("an account number must be digits", () => asService(() => db.query("update transfer_account set account_no='12ab567890' where id=1")));
      await expectError("only one account row", () => asService(() => db.query("insert into transfer_account (id, bank, account_no, account_name) values (2,'x bank','1234567890','ab')")));
      const target = "11111111-2222-4333-8444-555555555555";
      await expectError("a payer can't write a slip from the browser (the server does)", () => asUser(C1, () => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('payment',$1,$2,100,$3)", [target, C1, `${C1}/1-ab.jpg`])));
      const slip = (await asService(() => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('payment',$1,$2,159000,$3) returning id", [target, C1, `${C1}/1-ab.jpg`]))).rows[0].id;
      await expectError("one slip waiting per purchase", () => asService(() => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('payment',$1,$2,159000,$3)", [target, C1, `${C1}/2-ab.jpg`])));
      ok((await asUser(C1, () => db.query("select id from transfer_slips where id=$1", [slip]))).rows.length === 1, "the payer sees their slip");
      ok((await asUser(C2, () => db.query("select id from transfer_slips where id=$1", [slip]))).rows.length === 0, "another client doesn't");
      ok((await asUser(T, () => db.query("select id from transfer_slips where id=$1", [slip]))).rows.length === 0, "…nor a trainer");
      ok((await asUser(A, () => db.query("select id from transfer_slips where id=$1", [slip]))).rows.length === 1, "an admin does");
      await expectError("a bad kind is refused", () => asService(() => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('free',$1,$2,1,'x/y.jpg')", ["11111111-2222-4333-8444-555555555556", C1])));
      // slip pictures: own folder only; the QR picture: admins only
      await asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('pay-slips', $1)", [`${C1}/1-ab.jpg`]));
      ok(true, "the payer uploads a slip to their own folder");
      await expectError("…not to someone else's", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('pay-slips', $1)", [`${C2}/1-ab.jpg`])));
      ok((await asUser(C2, () => db.query("select name from storage.objects where bucket_id='pay-slips'"))).rows.length === 0, "another user can't list or read it");
      await expectError("a client can't put a QR picture", () => asUser(C1, () => db.query("insert into storage.objects (bucket_id, name) values ('pay-info', 'qr/1-ab.png')")));
      await asUser(A, () => db.query("insert into storage.objects (bucket_id, name) values ('pay-info', 'qr/1-ab.png')"));
      ok(true, "an admin uploads the QR picture");
      ok((await db.query("select public from storage.buckets where id='pay-slips'")).rows[0]?.public === false, "slips bucket is private");
    }
    // ================= 20261219000000_trainer_paperwork.sql (README 6.67): e-sign, forms to clients, trainer receipts =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261219000000_trainer_paperwork.sql"), "utf8"));
    {
      const PX = await mk("paper-out@x.com", { role: "client", full_name: "Not A Client" });
      const sig = "M10 10L50 20L90 30L130 40L170 50L210 60L250 70L290 80";
      const sess = "11111111-2222-4333-8444-666666666661";
      // signatures: written by the server only, read by the two people on it
      await expectError("a client can't write a signature from the browser", () => asUser(C1, () => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('session',$1,$2,$3,'x',$4,'client')", [sess, C1, T, sig])));
      await asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('session',$1,$2,$3,'Client One',$4,'trainer')", [sess, C1, T, sig]));
      ok((await asUser(C1, () => db.query("select id from signatures where subject_id=$1", [sess]))).rows.length === 1, "the client reads their signature");
      ok((await asUser(T, () => db.query("select id from signatures where subject_id=$1", [sess]))).rows.length === 1, "…and the trainer");
      ok((await asUser(C2, () => db.query("select id from signatures where subject_id=$1", [sess]))).rows.length === 0, "…nobody else");
      await expectError("one signature per session", () => asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('session',$1,$2,$3,'again',$4,'client')", [sess, C1, T, sig])));
      await expectError("strokes are path numbers only (nothing to inject when drawn back)", () => asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('form',gen_random_uuid(),$1,$2,'x',$3,'client')", [C1, T, sig + '"/><script>'])));
      ok((await db.query("select column_name from information_schema.columns where table_name='onsite_sessions' and column_name='signed_at'")).rows.length === 1, "onsite_sessions.signed_at added");
      // forms
      const form = (await asService(() => db.query("insert into client_forms (trainer_id, client_id, form_key, title) values ($1,$2,'health','ประวัติสุขภาพ') returning id", [T, C1]))).rows[0].id;
      await expectError("one open copy of a form per client", () => asService(() => db.query("insert into client_forms (trainer_id, client_id, form_key, title) values ($1,$2,'health','ประวัติสุขภาพ')", [T, C1])));
      await expectError("a client can't change answers from the browser", () => asUser(C1, () => db.query("update client_forms set answers='{\"0.1\":\"x\"}' where id=$1 returning id", [form]).then((r) => { if (!r.rows.length) throw new Error("no rows (refused)"); })));
      await expectError("done needs a time", () => asService(() => db.query("update client_forms set status='done' where id=$1", [form])));
      ok((await asUser(PX, () => db.query("select id from client_forms where id=$1", [form]))).rows.length === 0, "another client can't read the form");
      // who counts as the trainer's client
      ok((await asService(() => db.query("select public.was_client_of($1,$2) as y", [T, C1]))).rows[0].y === true, "was_client_of: an online client");
      ok((await asService(() => db.query("select public.was_client_of($1,$2) as y", [T, PX]))).rows[0].y === false, "was_client_of: a stranger isn't");
      await expectError("was_client_of is for the server only", () => asUser(T, () => db.query("select public.was_client_of($1,$2)", [T, PX])));
      // receipts: numbered without gaps per trainer, kind and year
      const row = (extra = {}) => JSON.stringify({ client_id: C1, seller: { name: "Coach Max", address: "Bangkok" }, buyer_name: "Client One", items: [{ desc: "เทรน", qty: 1, unit_satang: 100000 }], subtotal_satang: 100000, vat_bps: 0, vat_satang: 0, total_satang: 100000, ...extra });
      const r1 = (await asService(() => db.query("select * from public.issue_trainer_receipt($1,'receipt','2026-12-05',$2::jsonb)", [T, row()]))).rows[0];
      const r2 = (await asService(() => db.query("select * from public.issue_trainer_receipt($1,'receipt','2026-12-06',$2::jsonb)", [T, row()]))).rows[0];
      ok(r1.doc_no === "RC2026-0001" && r2.doc_no === "RC2026-0002", `receipt numbers run in order (${r1.doc_no}, ${r2.doc_no})`);
      ok((await asService(() => db.query("select * from public.issue_trainer_receipt($1,'receipt','2027-01-02',$2::jsonb)", [T, row()]))).rows[0].doc_no === "RC2027-0001", "…and start again each year");
      await expectError("a tax invoice needs VAT and the seller's tax ID", () => asService(() => db.query("select * from public.issue_trainer_receipt($1,'tax_invoice','2026-12-05',$2::jsonb)", [T, row()])));
      ok((await asService(() => db.query("select * from public.issue_trainer_receipt($1,'tax_invoice','2026-12-05',$2::jsonb)", [T, row({ seller: { name: "Coach Max", address: "Bangkok", tax_id: "0105536092641" }, subtotal_satang: 93458, vat_bps: 700, vat_satang: 6542, total_satang: 100000 })]))).rows[0].doc_no === "TX2026-0001", "a tax invoice from a VAT-registered seller, its own numbers");
      await expectError("totals must add up", () => asService(() => db.query("select * from public.issue_trainer_receipt($1,'receipt','2026-12-05',$2::jsonb)", [T, row({ total_satang: 99999 })])));
      ok((await db.query("select last_no from trainer_receipt_counters where trainer_id=$1 and doc_type='receipt' and year=2026", [T])).rows[0].last_no === 2, "a refused receipt doesn't use up a number");
      await expectError("a trainer can't issue from the browser", () => asUser(T, () => db.query("select * from public.issue_trainer_receipt($1,'receipt','2026-12-05',$2::jsonb)", [T, row()])));
      ok((await asUser(C1, () => db.query("select doc_no from trainer_receipts where client_id=$1", [C1]))).rows.length === 4, "the client reads receipts made out to them");
      ok((await asUser(PX, () => db.query("select doc_no from trainer_receipts"))).rows.length === 0, "…nobody else's");
      await expectError("a receipt can't be changed from the browser", () => asUser(T, () => db.query("update trainer_receipts set total_satang=1 where trainer_id=$1 returning id", [T]).then((r) => { if (!r.rows.length) throw new Error("no rows (refused)"); })));
      await expectError("void needs a time", () => asService(() => db.query("update trainer_receipts set status='void' where doc_no='RC2026-0001'")));
      await expectError("a tax profile with VAT needs a tax ID", () => asService(() => db.query("insert into trainer_tax_profiles (trainer_id, legal_name, address, vat_registered) values ($1,'x','y',true)", [T])));
      await expectError("counters aren't readable", () => asUser(T, () => db.query("select * from trainer_receipt_counters")));
    }
    // ================= 20261220000000_trainer_v2_p0.sql (README 6.68): Trainer V2 P0, switch off (QA-MATRIX ids in brackets) =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261220000000_trainer_v2_p0.sql"), "utf8"));
    {
      ok((await db.query("select enabled from feature_switches where key='trainer_v2'")).rows[0]?.enabled === false, "trainer_v2 switch exists and is off");
      ok((await db.query("select count(*)::int n from trainer_saas_plan_versions where status='draft'")).rows[0].n === 3 && (await db.query("select count(*)::int n from fee_policy_versions where status='approved'")).rows[0].n === 0, "plans and fee policy are seeded as drafts only (nothing approved)");
      const VT = await mk("v2coach@x.com", { role: "trainer", full_name: "V2 Coach" });
      const VT2 = await mk("v2coach2@x.com", { role: "trainer", full_name: "V2 Other" });
      await db.query("update profiles set approved_at = now() where id = any($1)", [[VT, VT2]]);
      const vc = [];
      for (let i = 0; i < 7; i++) vc.push(await mk(`v2c${i}@x.com`, { role: "client", full_name: `V2 Client ${i}` }));
      for (const c of vc) await db.query("insert into coaching_relationships (trainer_id, client_id) values ($1,$2)", [VT, c]);
      const use = async () => (await asUser(VT, () => db.query("select public.trainer_usage($1) u", [VT]))).rows[0].u;
      ok((await use()).plan === "free" && (await use()).connected.limit === 5 && (await use()).roster.limit === 20, "a trainer with no plan is on FREE: roster 20, connected 5");
      await expectError("another trainer can't read the usage", () => asUser(VT2, () => db.query("select public.trainer_usage($1)", [VT])));
      // [Q01] five connected seats, the sixth is refused; [Q04] a reservation that lapsed frees its seat
      for (let i = 0; i < 5; i++) await asService(() => db.query("select public.take_seat($1,$2,'connected')", [VT, vc[i]]));
      ok((await use()).connected.reserved === 5, "five invites reserve five connected seats");
      await expectError("[Q01] the sixth connected seat on FREE is refused", () => asService(() => db.query("select public.take_seat($1,$2,'connected')", [VT, vc[5]])));
      ok((await asService(() => db.query("select (public.take_seat($1,$2,'connected')).status s", [VT, vc[0]]))).rows[0].s === "reserved", "taking a held seat again is a no-op (idempotent)");
      await db.query("update trainer_client_seats set reserved_until = now() - interval '1 minute' where trainer_id=$1 and client_id=$2", [VT, vc[4]]);
      ok(!(await asService(() => db.query("select public.confirm_seat($1,$2) ok", [VT, vc[4]]))).rows[0].ok, "[Q04] a lapsed reservation can't be confirmed");
      await asService(() => db.query("select public.take_seat($1,$2,'connected')", [VT, vc[5]]));
      ok(true, "[Q04] …and its seat went to the next invite");
      // [Q03] two at once for the last roster seat: one gets it (a second connection waits on the lock, then sees it full)
      await db.query("update trainer_saas_plan_versions set roster_limit = 1 where plan_key='free'");
      const db2 = new pg.Client({ host: "localhost", port: 54399, user: "postgres", password: "pw", database: "app" });
      await db2.connect();
      await db.query("begin"); await db.query("set local role service_role");
      await db.query("select public.take_seat($1,$2,'roster')", [VT, vc[0]]);
      const second = db2.query("begin").then(() => db2.query("set local role service_role")).then(() => db2.query("select public.take_seat($1,$2,'roster')", [VT, vc[1]])).then(() => "taken", (e) => e.message).finally(() => db2.query("rollback"));
      await new Promise((r) => setTimeout(r, 300));
      await db.query("commit");
      const got = await second;
      ok(/quota_full:roster:1/.test(got), `[Q03] the last seat goes to one; the other is told it's full (${got})`);
      await db2.end();
      await db.query("update trainer_saas_plan_versions set roster_limit = 20 where plan_key='free'");
      // [Q06] / [Q26] switch off: a connected seat doesn't open online coaching; on: it does, without a paid package
      await asService(() => db.query("select public.confirm_seat($1,$2)", [VT, vc[0]]));
      const coach = async (who, c) => (await asUser(who, () => db.query("select public.can_coach_online($1) v", [c]))).rows[0].v;
      ok(!(await coach(VT, vc[0])), "[Q26] switch off: can_coach_online is client_paid (connected seat alone: no)");
      await expectError("[Q26] …so no program for an unpaid client", () => asUser(VT, () => db.query("select create_program($1)", [{ ...payload, client_id: vc[0], title: "BYO" }])));
      await db.query("update feature_switches set enabled = true where key='trainer_v2'");
      ok(await coach(VT, vc[0]) && await coach(vc[0], vc[0]), "[Q06] switch on: a connected BYO client gets online coaching without buying a package");
      ok(!!(await asUser(VT, () => db.query("select create_program($1) id", [{ ...payload, client_id: vc[0], title: "BYO" }]))).rows[0].id, "[Q06] …the coach sends a program");
      ok(!(await coach(VT, vc[1])), "…a reserved (not confirmed) seat doesn't");
      ok(!(await coach(VT2, vc[0])), "[Q07] …another trainer can't use it");
      await asService(() => db.query("select public.archive_seat($1,$2,'connected')", [VT, vc[0]]));
      ok(!(await coach(VT, vc[0])), "[Q11] archived: no new online coaching");
      await db.query("update feature_switches set enabled = false where key='trainer_v2'");
      // [Q07] the browser can't take seats, set origins or make quotes
      await expectError("[Q07] a trainer can't take a seat from the browser", () => asUser(VT, () => db.query("select public.take_seat($1,$2,'connected')", [VT, vc[6]])));
      await expectError("[Q07] …nor write an origin", () => asUser(VT, () => db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'byo')", [VT, vc[6]])));
      await expectError("[Q07] …nor make a quote", () => asUser(VT, () => db.query("select public.make_quote($1,$2,'payment',100000,false)", [VT, vc[6]])));
      // quotes: nothing until the policy is approved
      await expectError("no quote while the fee policy is a draft", () => asService(() => db.query("select public.make_quote($1,$2,'payment',100000,false)", [VT, vc[6]])));
      await db.query("update fee_policy_versions set status='approved', approved_at=now() where version=1");
      const quote = async (c, base, trial = false, kind = "payment") => (await asService(() => db.query("select (q).* from (select public.make_quote($1,$2,$3,$4,$5) q) x", [VT, c, kind, base, trial]))).rows[0];
      // [Q19] no origin and no history: review, no fee (never a 20% fallback)
      const rv = await quote(vc[6], 1000000);
      ok(rv.classification === "review" && rv.fee_bps === null && rv.fee_satang === null, "[Q19] no origin: held for review, no fee guessed");
      // [Q13] BYO: 0
      await db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'byo')", [VT, vc[1]]);
      const b = await quote(vc[1], 1000000);
      ok(b.classification === "byo" && b.fee_satang === "0", "[Q13] BYO: 0 GP on 10,000 baht");
      // [Q14] marketplace: trial 10% (doesn't use up first), first 10%, then repeat 5%
      await db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'marketplace')", [VT, vc[2]]);
      const t1 = await quote(vc[2], 50000, true, "session_pack");
      await asService(() => db.query("select public.use_quote($1, gen_random_uuid())", [t1.id]));
      const f1 = await quote(vc[2], 1000000);
      ok(t1.classification === "marketplace_trial" && t1.fee_satang === "5000" && f1.classification === "marketplace_first" && f1.fee_satang === "100000", "[Q14] trial 10%, and the first full pack is still 'first' (10% = 1,000 baht)");
      const order1 = "11111111-2222-4333-8444-777777777771";
      await asService(() => db.query("select public.use_quote($1,$2)", [f1.id, order1]));
      await asService(() => db.query("select public.use_quote($1,$2)", [f1.id, order1]));
      ok((await db.query("select count(*)::int n from fee_ledger where quote_id=$1", [f1.id])).rows[0].n === 1, "[Q20] using a quote twice for the same order books the fee once");
      await expectError("[Q20] …and it can't pay for another order", () => asService(() => db.query("select public.use_quote($1, gen_random_uuid())", [f1.id])));
      const r1 = await quote(vc[2], 1000000);
      ok(r1.classification === "marketplace_repeat" && r1.fee_satang === "50000", "[Q14] then repeat: 5% (500 baht)");
      // [Q15] an expired quote can't be used
      await db.query("update order_quotes set expires_at = now() - interval '1 second' where id=$1", [r1.id]);
      await expectError("[Q15] an expired quote is refused (ask again)", () => asService(() => db.query("select public.use_quote($1, gen_random_uuid())", [r1.id])));
      // [Q17] refunds: reversals from the same snapshot, never more than booked
      await asService(() => db.query("select public.reverse_fee($1, 40000, 'partial')", [f1.id]));
      await expectError("[Q17] reversals can't exceed the fee booked", () => asService(() => db.query("select public.reverse_fee($1, 60001, 'too much')", [f1.id])));
      await asService(() => db.query("select public.reverse_fee($1, 60000, 'rest')", [f1.id]));
      ok((await db.query("select sum(amount_satang)::int n from fee_ledger where quote_id=$1", [f1.id])).rows[0].n === 0, "[Q17] fee and reversals add up to zero after a full refund (exact satang)");
      // [Q18] legacy: paid together before V2, no origin → legacy (the existing snapshot applies), not stored as an origin
      await db.query("insert into payments (client_id, trainer_id, amount_satang, status, paid_at, provider) values ($1,$2,159000,'succeeded',now(),'mock')", [vc[3], VT]).catch(async () => {
        const sub = (await db.query("insert into subscriptions (client_id, package_id, status) values ($1,$2,'pending') returning id", [vc[3], onlinePkg])).rows[0].id;
        await db.query("insert into payments (client_id, subscription_id, trainer_id, amount_satang, status, paid_at, provider) values ($1,$2,$3,159000,'succeeded',now(),'mock')", [vc[3], sub, VT]);
      });
      const lg = await quote(vc[3], 1000000);
      ok(lg.classification === "legacy" && lg.fee_bps === null, "[Q18] a pair paid before V2 is legacy: no V2 fee, the old snapshot stays");
      ok((await db.query("select count(*)::int n from trainer_client_origins where client_id=$1", [vc[3]])).rows[0].n === 0, "…and nothing is backfilled into origins");
      await expectError("[Q07] origins of another trainer aren't readable", () => asUser(VT2, () => db.query("select origin from trainer_client_origins where trainer_id=$1", [VT]).then((r) => { if (!r.rows.length) throw new Error("none (hidden)"); })));
      // [Q21] SaaS: pending gives nothing; paid turns the plan on once; renewing early starts from the old end
      const coachPlan = (await db.query("select id from trainer_saas_plan_versions where plan_key='coach'")).rows[0].id;
      const sub1 = (await asService(() => db.query("insert into trainer_saas_subscriptions (trainer_id, plan_version_id, term) values ($1,$2,'month') returning id", [VT, coachPlan]))).rows[0].id;
      const inv1 = (await asService(() => db.query("insert into trainer_saas_invoices (trainer_id, subscription_id, plan_version_id, term, amount_satang) values ($1,$2,$3,'month',19900) returning id", [VT, sub1, coachPlan]))).rows[0].id;
      ok((await use()).plan === "free", "[Q21] an unpaid plan gives nothing yet");
      await asService(() => db.query("select public.activate_saas_invoice($1)", [inv1]));
      await asService(() => db.query("select public.activate_saas_invoice($1)", [inv1]));
      const u2 = await use();
      ok(u2.plan === "coach" && u2.connected.limit === 20 && u2.roster.limit === null, "[Q21] paid: COACH (roster no package limit, connected 20); paying twice changes nothing");
      const end1 = (await db.query("select current_period_end e from trainer_saas_subscriptions where id=$1", [sub1])).rows[0].e;
      const inv2 = (await asService(() => db.query("insert into trainer_saas_invoices (trainer_id, subscription_id, plan_version_id, term, amount_satang) values ($1,$2,$3,'month',19900) returning id", [VT, sub1, coachPlan]))).rows[0].id;
      const paid2 = (await asService(() => db.query("select (public.activate_saas_invoice($1)).period_start s", [inv2]))).rows[0].s;
      ok(+new Date(paid2) === +new Date(end1), "[Q21] renewing early starts from the old end date");
      await expectError("[Q21] SaaS invoices aren't written from the browser", () => asUser(VT, () => db.query("insert into trainer_saas_invoices (trainer_id, subscription_id, plan_version_id, term, amount_satang) values ($1,$2,$3,'month',1)", [VT, sub1, coachPlan])));
      ok((await asUser(VT2, () => db.query("select id from trainer_saas_invoices"))).rows.length === 0, "[Q07] …nor read by another trainer");
      // [Q10] after the period and the 7-day grace: back to FREE limits (seats are kept, not deleted)
      await db.query("update trainer_saas_subscriptions set current_period_start = now() - interval '70 days', current_period_end = now() - interval '8 days' where id=$1", [sub1]);
      ok((await use()).plan === "free" && (await db.query("select count(*)::int n from trainer_client_seats where trainer_id=$1", [VT])).rows[0].n > 0, "[Q10] after grace: FREE again, seats kept");
      await db.query("update trainer_saas_subscriptions set current_period_end = now() - interval '2 days' where id=$1", [sub1]);
      ok((await use()).plan === "coach", "[Q10] …within the 7-day grace the plan still holds");
      await expectError("a slip of a bad kind is still refused", () => asService(() => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('nope',$1,$2,1,'x/y.jpg')", [inv1, VT])));
      ok((await asService(() => db.query("insert into transfer_slips (kind, target_id, payer_id, amount_satang, slip_path) values ('saas',$1,$2,19900,$3) returning id", [inv1, VT, `${VT}/1-ab.jpg`]))).rows.length === 1, "a SaaS invoice can be paid by transfer slip");
      // the old gate is unchanged
      ok(/client_paid/.test((await db.query("select pg_get_functiondef('public.can_coach_online(uuid)'::regprocedure) d")).rows[0].d) && !/true\s*;?\s*\$\$/.test((await db.query("select pg_get_functiondef('public.client_paid(uuid)'::regprocedure) d")).rows[0].d), "client_paid is untouched; can_coach_online builds on it");
      await db.query("update fee_policy_versions set status='draft', approved_at=null where version=1");
    }
    // ================= 20261221000000_trainer_v2_hybrid.sql (README 6.70): the Hybrid fee when the client pays =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261221000000_trainer_v2_hybrid.sql"), "utf8"));
    {
      const HT = await mk("hybcoach@x.com", { role: "trainer", full_name: "Hybrid Coach" });
      await db.query("update profiles set approved_at = now() where id = $1", [HT]);
      const hc = [];
      for (let i = 0; i < 4; i++) hc.push(await mk(`hyb${i}@x.com`, { role: "client", full_name: `Hyb ${i}` }));
      await db.query("update fee_policy_versions set status='approved', approved_at=now() where version=1");
      ok((await db.query("select gateway_fee_payer from fee_policy_versions where version=1")).rows[0].gateway_fee_payer === "trainer", "decision 2: the trainer pays processing fees (policy column)");
      const bal = async () => (await asService(() => db.query("select * from public.trainer_balance($1)", [HT]))).rows[0];
      const sub = async (c) => (await db.query("insert into subscriptions (client_id, package_id, status) values ($1,$2,'pending') returning id", [c, onlinePkg])).rows[0].id;
      const pay = async (c, amount, extra = {}) => (await db.query("insert into payments (client_id, subscription_id, trainer_id, amount_satang, status, paid_at, provider, fee_pct, hold_days, held_for_review, gateway_fee_satang, quote_id) values ($1,$2,$3,$4,'succeeded', now() - interval '30 days','mock',$5,7,$6,$7,$8) returning id",
        [c, await sub(c), HT, amount, extra.fee ?? 20, extra.held ?? false, extra.gw ?? 0, extra.quote ?? null])).rows[0].id;
      const quote = async (c, base, trial = false, kind = "payment") => (await asService(() => db.query("select (q).* from (select public.make_quote($1,$2,$3,$4,$5) q) x", [HT, c, kind, base, trial]))).rows[0];
      // an old row (no quote, no hold, no gateway fee) counts exactly as before
      await pay(hc[0], 100000);
      ok(Number((await bal()).available) === 80000, "a row from before: same as the old balance (20% fallback kept for old rows)");
      // a bound quote is used after it expired (a transfer approved days later); bound to one order only
      await db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'byo')", [HT, hc[1]]);
      const qb = await quote(hc[1], 300000);
      const order = "11111111-2222-4333-8444-888888888881";
      await asService(() => db.query("select public.bind_quote($1,$2)", [qb.id, order]));
      await expectError("a bound quote can't be bound to another order", () => asService(() => db.query("select public.bind_quote($1, gen_random_uuid())", [qb.id])));
      await db.query("update order_quotes set expires_at = now() - interval '3 days' where id=$1", [qb.id]);
      ok((await asService(() => db.query("select (public.use_quote($1,$2)).classification c", [qb.id, order]))).rows[0].c === "byo", "a bound quote still pays its own order after it expired (transfer approved later)");
      // two first-purchase quotes at once: the second one paid becomes repeat (5%)
      await db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'marketplace')", [HT, hc[2]]);
      const f1 = await quote(hc[2], 1000000), f2 = await quote(hc[2], 1000000);
      ok(f1.classification === "marketplace_first" && f2.classification === "marketplace_first", "two quotes taken at once both say first…");
      await asService(() => db.query("select public.use_quote($1, gen_random_uuid())", [f1.id]));
      const u2 = (await asService(() => db.query("select (q).* from (select public.use_quote($1, gen_random_uuid()) q) x", [f2.id]))).rows[0];
      ok(u2.classification === "marketplace_repeat" && u2.fee_satang === "50000", "[Q15] …the one paid second is booked as repeat (5%), never two firsts");
      // decision 1: origin unknown when paid → held, not withdrawable, then the admin decides and it is released
      const rq = await quote(hc[3], 500000);
      ok(rq.classification === "review", "no origin, no history: review");
      const rorder = await pay(hc[3], 500000, { fee: 10, held: true, quote: rq.id });
      await asService(() => db.query("select public.bind_quote($1,$2)", [rq.id, rorder]));
      await asService(() => db.query("select public.use_quote($1,$2)", [rq.id, rorder]));
      ok(Number((await bal()).available) === 80000 && Number((await bal()).pending) === 450000, "[Q19] decision 1: held money is never withdrawable (shows as pending)");
      await expectError("resolve needs a decided origin", () => asService(() => db.query("select public.resolve_review($1,$2)", [HT, hc[3]])));
      await db.query("insert into trainer_client_origins (trainer_id, client_id, origin) values ($1,$2,'byo')", [HT, hc[3]]);
      ok((await asService(() => db.query("select public.resolve_review($1,$2) n", [HT, hc[3]]))).rows[0].n === 1, "the admin decides: one held order resolved");
      const after = (await db.query("select fee_pct::float f, held_for_review h from payments where id=$1", [rorder])).rows[0];
      ok(after.f === 0 && after.h === false && Number((await bal()).available) === 80000 + 500000, "…BYO: 0% and released to withdraw");
      ok((await asService(() => db.query("select public.resolve_review($1,$2) n", [HT, hc[3]]))).rows[0].n === 0, "resolving again changes nothing");
      // decision 2: a processing fee comes off the trainer's share
      await pay(hc[1], 100000, { fee: 0, gw: 3650 });
      ok(Number((await bal()).available) === 580000 + 100000 - 3650, "decision 2: the gateway fee comes off the trainer's share");
      await expectError("a gateway fee can't exceed the payment", () => pay(hc[1], 100, { gw: 101 }));
      await expectError("[Q07] the browser can't resolve or bind", () => asUser(HT, () => db.query("select public.resolve_review($1,$2)", [HT, hc[3]])));
      await db.query("update fee_policy_versions set status='draft', approved_at=null where version=1");
    }
    // ================= 20261222000000_own_members_launch.sql (README 6.71): สมาชิกของฉัน + launch prices =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261222000000_own_members_launch.sql"), "utf8"));
    {
      const OT = await mk("owncoach@x.com", { role: "trainer", full_name: "Own Coach" });
      await db.query("update profiles set approved_at = now() where id = $1", [OT]);
      const add = async (name, extra = {}) => (await asService(() => db.query("select (k).* from (select public.add_own_pack($1,$2::jsonb) k) x", [OT, JSON.stringify({ member_name: name, title: "PT 10", sessions: 10, price_satang: 1200000, starts_on: "2026-12-01", expires_on: "2027-03-01", ...extra })]))).rows[0];
      const k = await add("Member A");
      ok(k.used === 0 && k.status === "active", "a trainer's own package (outside the app)");
      await expectError("the browser can't add packages", () => asUser(OT, () => db.query("select public.add_own_pack($1,$2::jsonb)", [OT, JSON.stringify({ member_name: "x", title: "y", sessions: 1, starts_on: "2026-12-01" })])));
      const sig = "M10 10L50 20L90 30L130 40L170 50L210 60L250 70L290 80";
      await asService(() => db.query("select public.use_own_pack($1,$2,'Member A',$3,'')", [k.id, OT, sig]));
      ok((await db.query("select used from own_packs where id=$1", [k.id])).rows[0].used === 1, "a session used, signed on the trainer's phone");
      await expectError("signature strokes are checked", () => asService(() => db.query("select public.use_own_pack($1,$2,'A',$3,'')", [k.id, OT, sig + "<x>"])));
      const two = await add("Member B", { sessions: 1 });
      await asService(() => db.query("select public.use_own_pack($1,$2,'','','')", [two.id, OT]));
      ok((await db.query("select status from own_packs where id=$1", [two.id])).rows[0].status === "finished", "used up → finished");
      await expectError("no session past the package", () => asService(() => db.query("select public.use_own_pack($1,$2,'','','')", [two.id, OT])));
      const u = (await db.query("select id from own_pack_uses where pack_id=$1", [two.id])).rows[0].id;
      await asService(() => db.query("select public.undo_own_pack_use($1,$2)", [u, OT]));
      ok((await db.query("select used, status from own_packs where id=$1", [two.id])).rows[0].status === "active", "undo the same day: back to active");
      ok((await asUser(OT, () => db.query("select id from own_packs"))).rows.length === 2 && (await asUser(C2, () => db.query("select id from own_packs"))).rows.length === 0, "only the trainer reads their packages");
      // launch prices (คุณ Max 5 ธ.ค. 2569): COACH 990 / PRO 1,990 yearly for the first 300, first year only
      const lp = (await db.query("select plan_key, launch_annual_satang::int a, launch_limit l, launch_locked k from trainer_saas_plan_versions where version=1 order by plan_key")).rows;
      ok(lp.find((r) => r.plan_key === "coach").a === 99000 && lp.find((r) => r.plan_key === "pro").a === 199000 && lp.every((r) => r.plan_key === "free" || (r.l === 300 && r.k === false)), "launch: COACH 990 / PRO 1,990 a year, 300 places, first year only");
      await expectError("nothing sells while the plan is a draft", () => asService(() => db.query("select public.create_saas_order($1,'coach','year')", [OT])));
      await db.query("update trainer_saas_plan_versions set status='approved', approved_at=now() where version=1");
      const o1 = (await asService(() => db.query("select (i).* from (select public.create_saas_order($1,'coach','year') i) x", [OT]))).rows[0];
      ok(Number(o1.amount_satang) === 99000 && Number(o1.list_price_satang) === 199000, "first purchase: the launch price, the list price kept on the invoice");
      const again = (await asService(() => db.query("select (i).* from (select public.create_saas_order($1,'coach','year') i) x", [OT]))).rows[0];
      ok(again.id === o1.id, "asking again returns the order still waiting (no second order)");
      await asService(() => db.query("select public.activate_saas_invoice($1)", [o1.id]));
      const renew = (await asService(() => db.query("select (i).* from (select public.create_saas_order($1,'coach','year') i) x", [OT]))).rows[0];
      ok(Number(renew.amount_satang) === 199000, "renewal: the list price (the launch price was for the first year)");
      await expectError("a plan change mid-term is refused", () => asService(() => db.query("select public.create_saas_order($1,'pro','year')", [OT])));
      // the last launch place goes to one trainer only
      await db.query("update trainer_saas_plan_versions set launch_limit = (select public.saas_launch_used(id)) + 1 where plan_key='pro' and version=1");
      const P1 = await mk("launch1@x.com", { role: "trainer" }), P2 = await mk("launch2@x.com", { role: "trainer" });
      const a1 = (await asService(() => db.query("select (i).* from (select public.create_saas_order($1,'pro','year') i) x", [P1]))).rows[0];
      const a2 = (await asService(() => db.query("select (i).* from (select public.create_saas_order($1,'pro','year') i) x", [P2]))).rows[0];
      ok(Number(a1.amount_satang) === 199000 && Number(a2.amount_satang) === 399000, "the last launch place: one trainer gets it, the next pays the list price");
      await expectError("the browser can't create orders", () => asUser(P1, () => db.query("select public.create_saas_order($1,'coach','month')", [P1])));
      await db.query("update trainer_saas_plan_versions set status='draft', approved_at=null where version=1");
      // a client asks the trainer for a receipt / tax invoice
      await expectError("a client can't write a request from the browser", () => asUser(C1, () => db.query("insert into receipt_requests (client_id, trainer_id, doc_type, buyer_name, what) values ($1,$2,'receipt','x','y')", [C1, OT])));
      await expectError("a tax invoice request needs a tax ID and an address", () => asService(() => db.query("insert into receipt_requests (client_id, trainer_id, doc_type, buyer_name, what) values ($1,$2,'tax_invoice','x','y')", [C1, OT])));
      const rq = (await asService(() => db.query("insert into receipt_requests (client_id, trainer_id, doc_type, buyer_name, buyer_address, buyer_tax_id, what) values ($1,$2,'tax_invoice','Co','Bkk','0105536092641','PT 10') returning id", [C1, OT]))).rows[0].id;
      ok((await asUser(C1, () => db.query("select id from receipt_requests where id=$1", [rq]))).rows.length === 1 && (await asUser(OT, () => db.query("select id from receipt_requests where id=$1", [rq]))).rows.length === 1 && (await asUser(C2, () => db.query("select id from receipt_requests where id=$1", [rq]))).rows.length === 0, "a request: the client and the trainer read it, nobody else");
    }
    // ================= 20261223000000_trainer_signs.sql (README 6.72): the trainer signs forms and receipts =================
    for (let i = 0; i < 2; i++) await db.query(fs.readFileSync(path.join(root, "migrations/20261223000000_trainer_signs.sql"), "utf8"));
    {
      const ST = await mk("signcoach@x.com", { role: "trainer", full_name: "Sign Coach" });
      const SC = await mk("signclient@x.com", { role: "client", full_name: "Sign Client" });
      const pen = "M10 10L20 20L30 30L40 40";
      const fm = (await asService(() => db.query("insert into client_forms (trainer_id, client_id, form_key, title, answers) values ($1,$2,'agreement','สัญญา','{\"0.2.0.0\":\"PT 10\"}'::jsonb) returning id", [ST, SC]))).rows[0].id;
      await asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('form_trainer',$1,$2,$3,'Sign Coach',$4,'trainer')", [fm, SC, ST, pen]));
      await asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('form',$1,$2,$3,'Sign Client',$4,'client')", [fm, SC, ST, pen]));
      ok((await asUser(SC, () => db.query("select subject from signatures where subject_id=$1 order by subject", [fm]))).rows.map((r) => r.subject).join() === "form,form_trainer", "a form keeps both signatures; the client reads the trainer's");
      await expectError("signature subjects are still checked", () => asService(() => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('nope',$1,$2,$3,'x',$4,'trainer')", [fm, SC, ST, pen])));
      await expectError("nobody writes a trainer's signature from the browser", () => asUser(ST, () => db.query("insert into signatures (subject, subject_id, client_id, trainer_id, signer_name, strokes, device) values ('form_trainer',gen_random_uuid(),$1,$2,'x',$3,'trainer')", [SC, ST, pen])));
      await asService(() => db.query("insert into trainer_tax_profiles (trainer_id, legal_name, address, sign_strokes) values ($1,'Sign Coach','Bkk',$2)", [ST, pen]));
      await expectError("a saved signature is only drawing commands", () => asService(() => db.query("update trainer_tax_profiles set sign_strokes='<script>' where trainer_id=$1", [ST])));
      const rc = (await asService(() => db.query("select * from public.issue_trainer_receipt($1,'receipt','2026-12-05',$2::jsonb)", [ST, JSON.stringify({ client_id: SC, seller: { name: "Sign Coach", address: "Bkk" }, buyer_name: "Sign Client", items: [{ desc: "PT", qty: 1, unit_satang: 100000 }], subtotal_satang: 100000, vat_bps: 0, vat_satang: 0, total_satang: 100000 })]))).rows[0];
      await asService(() => db.query("update trainer_receipts set seller_sign=$2 where id=$1", [rc.id, pen]));
      ok((await asUser(SC, () => db.query("select seller_sign from trainer_receipts where id=$1", [rc.id]))).rows[0]?.seller_sign === pen, "the client sees the receipt with the trainer's signature");
      await expectError("a receipt's signature is only drawing commands", () => asService(() => db.query("update trainer_receipts set seller_sign='M1 1<x>' where id=$1", [rc.id])));
    }
    // ================= check_migrations.sql (README 6.57): tells which files a database has had =================
    {
      const chk = fs.readFileSync(path.join(root, "check_migrations.sql"), "utf8");
      const rows = (await db.query(chk)).rows;
      const files = fs.readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
      ok(rows.length === files.length && rows.every((r, i) => r.migration === files[i]), "check_migrations lists every migration file, in order");
      const pending = rows.filter((r) => !r.applied).map((r) => r.migration);
      ok(JSON.stringify(pending) === JSON.stringify([]), `check_migrations: pending = ${pending.join(", ") || "none"}`);
    }
  }
} catch (e) {
  ok(false, "unexpected: " + e.message);
} finally {
  await db.end();
  await pgServer.stop();
  console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
  process.exit(failures ? 1 : 0);
}
