// Puts the database in order while Vercel builds the site: node db/migrate.mjs. Safe to run on every build.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { databaseUrl, TEST_DB } from "./url.mjs";

/** The whole script as one statement: Neon's web connection takes one at a time, and this way it is all or nothing. */
export const migration = async () => `do $migration$ begin perform pg_advisory_xact_lock(815000); execute $script$${await readFile(new URL("./001_events.sql", import.meta.url), "utf8")}$script$; end $migration$`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { neon } = await import("@neondatabase/serverless"), url = databaseUrl(), live = process.env.VERCEL_ENV === "production", sql = neon(url);
  if (!live) {
    const first = neon(process.env.DATABASE_URL);
    if (!(await first.query("select 1 from pg_database where datname = $1", [TEST_DB])).length) await first.query(`create database ${TEST_DB}`);
  }
  await sql.query(await migration());
  // The one-time set-up link: only its fingerprint is here, and only until the PINs are set.
  if (process.env.SETUP_CODE_SHA256) await sql.query("update events.settings set setup_code = $1 where owner_pin is null", [process.env.SETUP_CODE_SHA256]);
  // Who sells: [{ name, pin }], the PINs as core.js's hashPin writes them, and only until the dashboard is set up.
  if (process.env.PEOPLE) await sql.query("insert into events.people (name, pin) select x->>'name', x->>'pin' from jsonb_array_elements($1::jsonb) x where (select owner_pin from events.settings where id = 1) is null on conflict (name) do update set pin = excluded.pin", [process.env.PEOPLE]);
  // One-off clean-up before the stall opens (24 Dec 2026): orders received before this moment are deleted, and with them the
  // signed-in Sunmis that took them, so the first Sunmi to sign in is "1, 2, 3" again. Only on the live database, and only while
  // CLEAR_ORDERS_BEFORE is set. Orders received later are never touched, so a build that runs again later does no harm.
  if (live && process.env.CLEAR_ORDERS_BEFORE) {
    const before = new Date(process.env.CLEAR_ORDERS_BEFORE);
    if (Number.isNaN(before.getTime())) throw new Error("CLEAR_ORDERS_BEFORE is not a date");
    const gone = await sql.query("delete from events.orders where received_at < $1::timestamptz returning 1", [before.toISOString()]);
    const out = await sql.query("delete from events.devices where role = 'staff' and not exists (select 1 from events.orders o where o.device_id = devices.id) returning 1");
    console.log(`Cleared ${gone.length} orders and ${out.length} signed-in Sunmis received before ${before.toISOString()}.`);
  }
  console.log(`The ${live ? "live" : "test"} database is ready.`);
}
