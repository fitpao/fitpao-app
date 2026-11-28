// One-step database setup for a NEW or partly set-up Supabase project (6.62).
// Runs every file in supabase/migrations in name order, each in its own transaction, and records it in
// supabase_migrations.schema_migrations (the same table the Supabase CLI uses, so `supabase db push` stays in step later).
// A file already recorded there is skipped; a file that fails rolls back and stops the run (nothing half-applied).
// seed.sql (starter packages) runs once, only when public.packages is empty.
//
// Runs only when SUPABASE_DB_URL is set (Supabase → Connect → Session pooler connection string); otherwise it does nothing,
// so it is safe to leave in front of the build:  node scripts/db-migrate.mjs && next build
// After the first successful deploy, delete SUPABASE_DB_URL from Vercel so later builds never touch the database.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.log("[db-migrate] SUPABASE_DB_URL not set: skipped");
  process.exit(0);
}

const root = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "supabase");
const dir = path.join(root, "migrations");
const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const db = new pg.Client({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });

try {
  await db.connect();
  await db.query(`create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
  const done = new Set((await db.query("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version));
  let ran = 0;
  for (const f of files) {
    const [version, ...rest] = f.replace(/\.sql$/, "").split("_");
    if (done.has(version)) continue;
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    process.stdout.write(`[db-migrate] ${f} … `);
    await db.query("begin");
    try {
      await db.query(sql);
      await db.query("insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)", [version, rest.join("_"), [sql]]);
      await db.query("commit");
      ran++;
      console.log("ok");
    } catch (e) {
      await db.query("rollback").catch(() => {});
      console.log("FAILED");
      throw new Error(`${f}: ${e.message}`);
    }
  }
  const seed = path.join(root, "seed.sql");
  const empty = (await db.query("select count(*)::int n from public.packages")).rows[0].n === 0;
  if (empty && fs.existsSync(seed)) {
    await db.query(fs.readFileSync(seed, "utf8"));
    console.log("[db-migrate] seed.sql (starter packages) ok");
  }
  console.log(`[db-migrate] done: ${ran} new, ${files.length - ran} already there`);
} catch (e) {
  console.error(`[db-migrate] stopped: ${e.message}`);
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
