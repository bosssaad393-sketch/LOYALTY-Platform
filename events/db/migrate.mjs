// Puts the database in order while Vercel builds the site: node db/migrate.mjs. Safe to run on every build.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

/** The whole script as one statement: Neon's web connection takes one at a time, and this way it is all or nothing. */
export const migration = async () => `do $migration$ begin perform pg_advisory_xact_lock(815000); execute $script$${await readFile(new URL("./001_events.sql", import.meta.url), "utf8")}$script$; end $migration$`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing: connect the database to this project on Vercel first.");
  const { neon } = await import("@neondatabase/serverless"), sql = neon(process.env.DATABASE_URL);
  await sql.query(await migration());
  // The one-time set-up link: only its fingerprint is here, and only until the PINs are set.
  if (process.env.SETUP_CODE_SHA256) await sql.query("update events.settings set setup_code = $1 where owner_pin is null", [process.env.SETUP_CODE_SHA256]);
  console.log("The database is ready.");
}
