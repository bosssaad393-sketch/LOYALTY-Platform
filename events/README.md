# Orbyn Events

A pop-up stall: one item, a number on every order, a page the customer follows, a sales dashboard. Separate from the
restaurant product: its own app (`co.orbyn.events`), its own site, its own database schema.

- `db/001_events.sql` the whole database: schema `events` and the `ev_*` functions. `db/migrate.mjs` runs it while Vercel
  builds the site; running it again changes nothing.
- `core.js` the server (one router); `api/[name].js` runs it on Vercel, with a free Neon database from Vercel's own
  Storage page (it sets `DATABASE_URL`). Put the database in Frankfurt, beside the server (`fra1`).
- `site/` the pages, plain files: `/` (what the QR code opens: menu, order, or type a number to follow an order), `/o/<order>` (the customer's order),
  `/sell` (Sunmi), `/dashboard`, `/app` (links for the staff), `/setup#<one-time code>`.
- `tools/sign.mjs <1|2|3> <out.html>` the printed sign with the one QR code, three designs; `tools/scene.mjs` its souq drawing (also the page's header).
- `app/` the Android app: the selling page plus the Sunmi's printer. `SITE=https://... bash app/build.sh`.
- `dev.mjs` everything on this PC with an empty database in memory: `node dev.mjs`.
- Tests: `node --test "test/*.test.mjs"` (needs `@electric-sql/pglite` and `jsqr`, or their paths in `PGLITE` and `JSQR`).

A sale is kept on the Sunmi first and sent after; the same order sent twice stays one order. The day turns over at 05:00.
VAT is printed only when a VAT number is set in the dashboard.

An order from the QR code gets a number Q1, Q2... and waits under "To pay" on the Sunmi. It is made, and counted, only once
it is paid; unpaid it leaves the list after two hours. The dashboard can switch phone orders off: the code then shows the menu.

First deployment: Vercel project with root directory `events`, the Neon database connected to it, and `SETUP_CODE_SHA256` =
the fingerprint (sha256, base64url) of the one-time code in the set-up link. The free database gives 100 computing hours a
month: about 400 hours awake at its smallest size. The Sunmi stops asking when its screen is off, so it can sleep.
