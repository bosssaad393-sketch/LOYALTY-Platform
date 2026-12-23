# Orbyn Events

A pop-up stall: one item, a number on every order, a page the customer follows, a sales dashboard. Separate from the
restaurant product: its own app (`co.orbyn.events`), its own site, its own database schema.

- `db/001_events.sql` the whole database: schema `events` and the `ev_*` functions, open to the server's role only.
- `api/core.js` the server (one router, no packages); `api/index.ts` runs it as a Supabase edge function called `events`.
  Deploy it WITHOUT the JWT check (`verify_jwt: false` / `--no-verify-jwt`): it does its own sign-in, and with the check on
  every page and every Sunmi is refused.
- `site/` the pages, plain files: `/sell` (Sunmi), `/o/<order>` (customer), `/dashboard`, `/setup#<one-time code>`.
- `app/` the Android app: the selling page plus the Sunmi's printer. `SITE=https://... bash app/build.sh`.
- `dev.mjs` everything on this PC with an empty database in memory: `node dev.mjs`.
- Tests: `node --test "test/*.test.mjs"` (needs `@electric-sql/pglite` and `jsqr`, or their paths in `PGLITE` and `JSQR`).

A sale is kept on the Sunmi first and sent after; the same order sent twice stays one order. The day turns over at 05:00.
VAT is printed only when a VAT number is set in the dashboard.
