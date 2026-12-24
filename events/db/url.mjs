// Which database: the live site has the real one, every test build has its own beside it. They must never share sales.
export const TEST_DB = "orbyn_test";
export function databaseUrl(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is missing: connect the database to this project on Vercel first.");
  const u = new URL(env.DATABASE_URL);
  if (env.VERCEL_ENV !== "production") u.pathname = `/${TEST_DB}`;
  return u.href;
}
