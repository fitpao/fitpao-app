import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";

// Catalog check after all migrations: RLS on every table, no anon access, which SECURITY DEFINER functions signed-in
// users can call (each must check auth.uid() itself), permissive policies. npm run test:security
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, "..");
const dir = path.join(here, ".pgdata-audit");
fs.rmSync(dir, { recursive: true, force: true });
const server = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "pw", port: 54398, persistent: false, createPostgresUser: process.getuid?.() === 0, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
await server.initialise();
await server.start();
await server.createDatabase("app");
const db = new pg.Client({ host: "localhost", port: 54398, user: "postgres", password: "pw", database: "app" });
await db.connect();
let failures = 0;
const ok = (c, l) => { console.log(`${c ? "PASS" : "FAIL"}  ${l}`); if (!c) failures++; };
try {
  await db.query(fs.readFileSync(path.join(here, "supabase-stub.sql"), "utf8"));
  for (const f of fs.readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort()) await db.query(fs.readFileSync(path.join(root, "migrations", f), "utf8"));
  const noRls = (await db.query("select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1")).rows.map((r) => r.relname);
  ok(noRls.length === 0, `every public table has row level security${noRls.length ? `: missing ${noRls.join(", ")}` : ""}`);
  const anon = (await db.query("select distinct table_name, privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' order by 1, 2")).rows.map((a) => `${a.table_name}:${a.privilege_type}`);
  ok(anon.join(" ") === "feature_switches:SELECT packages:SELECT", `signed-out visitors may only read packages and feature switches (got: ${anon.join(" ") || "nothing"})`);
  const writes = (await db.query("select table_name, string_agg(distinct privilege_type, ',') p from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE') group by 1 order by 1")).rows;
  console.log(`INFO  tables signed-in users may write (RLS decides which rows): ${writes.map((w) => `${w.table_name}(${w.p})`).join(" ")}`);
  const odd = (await db.query("select distinct grantee, privilege_type from information_schema.role_table_grants where grantee in ('anon', 'authenticated') and table_schema = 'public' and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')")).rows;
  ok(odd.length === 0, "nobody signed in or out holds TRUNCATE, REFERENCES or TRIGGER on a table");
  const truePol = (await db.query("select tablename, policyname, cmd from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true') and cmd <> 'SELECT' order by 1")).rows;
  ok(truePol.length === 0, `no write policy lets everyone through${truePol.length ? `: ${truePol.map((p) => `${p.tablename}.${p.policyname}`).join(", ")}` : ""}`);
  const defs = (await db.query(`select p.proname, pg_get_functiondef(p.oid) src, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef order by 1`)).rows;
  const anonDefs = defs.filter((d) => d.anon);
  console.log(`INFO  SECURITY DEFINER functions: ${defs.length}; callable signed in: ${defs.filter((d) => d.auth).length}`);
  ok(anonDefs.every((d) => d.proname === "feature_on" || /RETURNS trigger/i.test(d.src)), `signed-out visitors can call no SECURITY DEFINER function but feature_on (got: ${anonDefs.filter((d) => d.proname !== "feature_on" && !/RETURNS trigger/i.test(d.src)).map((d) => d.proname).join(", ") || "none"})`);
  // signed-in callers must be checked inside the function; these two are reviewed and need no check
  // public switches; a yes/no on a workout id the caller must already know; whether a wellness provider is shown to
  // clients (public listing facts only, used by its policies, README 6.46)
  const reviewed = ["feature_on", "workout_logged", "wellness_listable"];
  const unchecked = defs.filter((d) => d.auth && !reviewed.includes(d.proname) && !/auth\.uid\(\)|is_admin|my_role|is_gym_staff|is_trainer_of|is_client_of/.test(d.src) && !/RETURNS trigger/i.test(d.src));
  ok(unchecked.length === 0, `every SECURITY DEFINER function a signed-in user can call checks who is asking${unchecked.length ? `: review ${unchecked.map((d) => d.proname).join(", ")}` : ""}`);
  const noPath = (await db.query("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') order by 1")).rows.map((r) => r.proname);
  ok(noPath.length === 0, `every SECURITY DEFINER function pins search_path${noPath.length ? `: ${noPath.join(", ")}` : ""}`);
  const buckets = (await db.query("select id, public from storage.buckets order by 1")).rows;
  console.log(`INFO  storage buckets: ${buckets.map((b) => `${b.id}${b.public ? " (public)" : ""}`).join(", ")}`);
  // promo pictures, approved coach photos, gyms' logos/covers, approved AI pictures and the profile pictures people chose to
  // add are public to read (by exact path: no one can list them), and the QR of the account people pay to (README 6.63,
  // shown on the page to pay); nothing else (README 6.43, 6.48, 6.54) — slips stay private (pay-slips)
  ok(buckets.filter((b) => b.public).every((b) => ["promo", "coach-photos", "gym-photos", "ai-assets", "avatars", "pay-info"].includes(b.id)), "only the promo pictures, approved coach photos, gym logos/covers, approved AI pictures, profile pictures and the payment QR are public");
  ok(buckets.some((b) => b.id === "pay-slips" && !b.public), "transfer slips are private");
  const avatarRead = (await db.query("select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT' and (coalesce(qual, '') like '%avatars%')")).rows;
  ok(avatarRead.length === 0, "no one can list the profile pictures (no read policy: a picture opens only by its exact address)");
  ok(buckets.some((b) => b.id === "ai-drafts" && !b.public), "AI drafts and reference pictures stay private");
  const aiPol = (await db.query("select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and (coalesce(qual, '') || coalesce(with_check, '')) like '%ai-assets%'")).rows;
  ok(aiPol.length === 0, `approved AI pictures are written by the server only${aiPol.length ? `: ${aiPol.map((p) => p.policyname).join(", ")}` : ""}`);
  const photoPol = (await db.query("select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and ((coalesce(qual, '') || coalesce(with_check, '')) like '%coach-photos%' or (coalesce(qual, '') || coalesce(with_check, '')) like '%gym-photos%')")).rows;
  ok(photoPol.length === 0, `coach photos and gym pictures are written by the server only (no storage policy lets users in)${photoPol.length ? `: ${photoPol.map((p) => p.policyname).join(", ")}` : ""}`);
  // pictures waiting to be checked: private, each user only in their own folder
  const staging = buckets.find((b) => b.id === "pic-staging");
  const stagingPol = (await db.query("select policyname, coalesce(qual, '') || coalesce(with_check, '') src from pg_policies where schemaname = 'storage' and tablename = 'objects' and (coalesce(qual, '') || coalesce(with_check, '')) like '%pic-staging%'")).rows;
  ok(!staging || (!staging.public && stagingPol.every((p) => /foldername/.test(p.src) && /auth\.uid\(\)/.test(p.src))), "pictures waiting for the check are private, each user in their own folder");
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await db.end();
  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED` : "ALL PASSED");
process.exit(failures ? 1 : 0);
