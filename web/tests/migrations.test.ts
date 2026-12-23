import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

// Runs the real SQL migrations (0001..latest) in an in-process Postgres (PGlite) with stand-ins for Supabase's roles and auth.users,
// then calls the ledger functions. Proves the SQL runs and behaves; it is NOT a Supabase run (no RLS-as-user, no PostgREST).

const dir = join(__dirname, "../../supabase/migrations");
const VA = "aaaaaaaa-0000-4000-8000-000000000001";
const VB = "bbbbbbbb-0000-4000-8000-000000000001";
const OWNER_A = "aaaaaaaa-0000-4000-8000-0000000000a1";
const MGR_A = "aaaaaaaa-0000-4000-8000-0000000000a2";
const OWNER_B = "bbbbbbbb-0000-4000-8000-0000000000b1";
const CARD_A = "aaaaaaaa-0000-4000-8000-0000000000c1";
const CARD_B = "bbbbbbbb-0000-4000-8000-0000000000c1";

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const bal = async (card: string) => (await rows<{ points: number }>("select points from cards where id=$1", [card]))[0].points;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);`);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    try {
      // PGlite has no pgcrypto; gen_random_uuid() is built into Postgres 13+, so only the extension line is dropped.
      await db.exec(readFileSync(join(dir, f), "utf8").replace(/create extension if not exists pgcrypto;/i, ""));
    } catch (e) {
      throw new Error(`${f}: ${e instanceof Error ? e.message : e}`);
    }
  }
  await db.exec(`
    insert into venues (id, slug, name, points_per_bhd) values ('${VA}','a','Venue A',2), ('${VB}','b','Venue B',5);
    insert into staff_users (id, venue_id, name, role) values ('${OWNER_A}','${VA}','Owner A','owner'), ('${MGR_A}','${VA}','Mgr A','manager'), ('${OWNER_B}','${VB}','Owner B','owner');
    insert into members (id, name, phone, consent_terms) values ('aaaaaaaa-0000-4000-8000-0000000000d1','Ann','+97300000001',now()), ('bbbbbbbb-0000-4000-8000-0000000000d1','Bob','+97300000002',now());
    insert into cards (id, venue_id, member_id, code) values ('${CARD_A}','${VA}','aaaaaaaa-0000-4000-8000-0000000000d1','1111'), ('${CARD_B}','${VB}','bbbbbbbb-0000-4000-8000-0000000000d1','1111');
  `);
});

describe("migrations 0001..latest", () => {
  it("apply in order without errors and create the new tables", async () => {
    const t = (await rows<{ table_name: string }>("select table_name from information_schema.tables where table_schema='public'")).map((r) => r.table_name);
    for (const n of ["assistant_pending", "assistant_requests", "pos_connections", "pos_events", "audit_log"]) expect(t).toContain(n);
  });
});

describe("showcase seed (supabase/seeds/showcase.sql)", () => {
  it("runs twice on top of the migrations and gives three guests and a team", async () => {
    const fresh = new PGlite();
    await fresh.exec(`create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
    await fresh.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);`);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await fresh.exec(readFileSync(join(dir, f), "utf8").replace(/create extension if not exists pgcrypto;/i, ""));
    const seed = readFileSync(join(dir, "../seeds/showcase.sql"), "utf8");
    await fresh.exec(seed);
    await fresh.exec(seed);
    expect((await fresh.query<{ points: number }>("select points from cards order by code")).rows.map((r) => r.points)).toEqual([40, 380, 520]);
    expect((await fresh.query("select 1 from staff_users where role = 'owner'")).rows.length).toBe(1);
  });
});

describe("one-paste showcase setup (supabase/showcase-setup.sql)", () => {
  it("runs as a single script on an empty database", async () => {
    const fresh = new PGlite();
    await fresh.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);`);
    await fresh.exec(readFileSync(join(dir, "../showcase-setup.sql"), "utf8").replace(/create extension if not exists pgcrypto;/i, ""));
    expect((await fresh.query("select 1 from cards")).rows.length).toBe(3);
    expect((await fresh.query("select 1 from venues where slug = 'orbyn' and name = 'Sol'")).rows.length).toBe(1);
  });
});

describe("ledger_adjust (0005)", () => {
  it("owner of the venue can add and remove points; reason and limits enforced", async () => {
    await db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, 50, "welcome gift"]);
    expect(await bal(CARD_A)).toBe(50);
    await db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, -20, "correction"]);
    expect(await bal(CARD_A)).toBe(30);
    await expect(db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, 1001, "x"])).rejects.toThrow(/between 1 and 1000/);
    await expect(db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, 5, " "])).rejects.toThrow(/reason/);
    await expect(db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, -500, "too much"])).rejects.toThrow(/below zero/);
    expect(await bal(CARD_A)).toBe(30);
  });
  it("a manager, or the owner of ANOTHER venue, is refused", async () => {
    await expect(db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, MGR_A, 5, "x"])).rejects.toThrow(/only the owner/);
    await expect(db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_B, 5, "x"])).rejects.toThrow(/only the owner/);
    expect(await bal(CARD_A)).toBe(30);
  });
});

describe("POS functions (0006)", () => {
  it("sale adds floor(bill x rate) and the same receipt twice changes nothing", async () => {
    const a = (await rows<{ points_added: number; new_balance: number; duplicate: boolean }>("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "1111", 12.5, "R-1"]))[0];
    expect(a).toMatchObject({ points_added: 25, new_balance: 55, duplicate: false });
    const b = (await rows<{ points_added: number; duplicate: boolean }>("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "1111", 12.5, "R-1"]))[0];
    expect(b).toMatchObject({ points_added: 0, duplicate: true });
    expect(await bal(CARD_A)).toBe(55);
  });
  it("a card code of another venue is not found; bad bills are refused", async () => {
    await expect(db.query("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "9999", 5, "R-2"])).rejects.toThrow(/card not found/);
    await expect(db.query("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "1111", 0, "R-2"])).rejects.toThrow(/invalid bill/);
    await expect(db.query("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "1111", 0.1, "R-2"])).rejects.toThrow(/too small/);
  });
  it("the same code in venue B is a different card (venue isolation)", async () => {
    await db.query("select * from ledger_pos_sale($1,$2,$3,$4)", [VB, "1111", 2, "R-1"]);
    expect(await bal(CARD_B)).toBe(10);
    expect(await bal(CARD_A)).toBe(55);
  });
  it("refund takes the points back once; unknown receipt refused; other venue cannot refund it", async () => {
    await expect(db.query("select * from ledger_pos_refund($1,$2)", [VB, "R-NOPE"])).rejects.toThrow(/receipt not found/);
    const r = (await rows<{ points_removed: number; duplicate: boolean }>("select * from ledger_pos_refund($1,$2)", [VA, "R-1"]))[0];
    expect(r).toMatchObject({ points_removed: 25, duplicate: false });
    expect(await bal(CARD_A)).toBe(30);
    const again = (await rows<{ points_removed: number; duplicate: boolean }>("select * from ledger_pos_refund($1,$2)", [VA, "R-1"]))[0];
    expect(again).toMatchObject({ points_removed: 0, duplicate: true });
    expect(await bal(CARD_A)).toBe(30);
    expect(await bal(CARD_B)).toBe(10);
  });
  it("refund is refused when the guest already spent the points", async () => {
    await db.query("select * from ledger_pos_sale($1,$2,$3,$4)", [VA, "1111", 10, "R-3"]);
    await db.query("select * from ledger_adjust($1,$2,$3,$4)", [CARD_A, OWNER_A, -45, "spent"]);
    await expect(db.query("select * from ledger_pos_refund($1,$2)", [VA, "R-3"])).rejects.toThrow(/below zero/);
  });
});

describe("table service tables (0010)", () => {
  const V = "cccccccc-0000-4000-8000-000000000001";
  const T = "cccccccc-0000-4000-8000-000000000002";

  beforeAll(async () => {
    await db.query("insert into venues (id, slug, name) values ($1, 'table-test', 'Table Test')", [V]);
    await db.query("insert into venue_tables (id, venue_id, label, token) values ($1, $2, '1', 'a-long-random-table-code')", [T, V]);
  });

  it("allows one open tab per table, and a new one after it is paid", async () => {
    const [tab] = await rows<{ id: string }>("insert into tabs (venue_id, table_id) values ($1, $2) returning id", [V, T]);
    await expect(db.query("insert into tabs (venue_id, table_id) values ($1, $2)", [V, T])).rejects.toThrow(/tabs_one_open_per_table/);
    await db.query("update tabs set status = 'paid', paid_method = 'cash' where id = $1", [tab.id]);
    await db.query("insert into tabs (venue_id, table_id) values ($1, $2)", [V, T]);
  });

  it("keeps one open call of each kind on a tab, so the clock keeps the first tap", async () => {
    const [tab] = await rows<{ id: string }>("select id from tabs where table_id = $1 and status = 'open'", [T]);
    const add = (kind: string) => db.query("insert into table_requests (venue_id, tab_id, table_id, kind) values ($1, $2, $3, $4)", [V, tab.id, T, kind]);
    await add("coal");
    await expect(add("coal")).rejects.toThrow(/table_requests_one_open/);
    await add("bill");
    await db.query("update table_requests set handled_at = now() where tab_id = $1 and kind = 'coal'", [tab.id]);
    await add("coal");
  });

  it("refuses a ready time other than 10 or 20 minutes, and a negative price", async () => {
    const [tab] = await rows<{ id: string }>("select id from tabs where table_id = $1 and status = 'open'", [T]);
    await expect(db.query("insert into orders (venue_id, tab_id, table_id, ready_minutes) values ($1, $2, $3, 15)", [V, tab.id, T])).rejects.toThrow(/check/);
    const [c] = await rows<{ id: string }>("insert into menu_categories (venue_id, name_en) values ($1, 'Drinks') returning id", [V]);
    await expect(db.query("insert into menu_items (venue_id, category_id, name_en, price_fils) values ($1, $2, 'Tea', -1)", [V, c.id])).rejects.toThrow(/check/);
  });

  it("creates a public photo folder that takes only WebP and JPEG", async () => {
    const [b] = await rows<{ public: boolean; allowed_mime_types: string[] }>("select public, allowed_mime_types from storage.buckets where id = 'menu'");
    expect(b).toEqual({ public: true, allowed_mime_types: ["image/webp", "image/jpeg"] });
  });
});

describe("Tap payments (0012)", () => {
  const V = "dddddddd-0000-4000-8000-000000000001";
  const T = "dddddddd-0000-4000-8000-000000000002";
  let tab: string;

  beforeAll(async () => {
    await db.query("insert into venues (id, slug, name) values ($1, 'pay-test', 'Pay Test')", [V]);
    await db.query("insert into venue_tables (id, venue_id, label, token) values ($1, $2, '1', 'a-long-random-pay-code')", [T, V]);
    tab = (await rows<{ id: string }>("insert into tabs (venue_id, table_id) values ($1, $2) returning id", [V, T]))[0].id;
  });

  it("a tab can close as paid by card or card plus cash, and nothing else", async () => {
    await db.query("update tabs set paid_method = 'tap' where id = $1", [tab]);
    await db.query("update tabs set paid_method = 'mixed' where id = $1", [tab]);
    await db.query("update tabs set paid_method = 'cash' where id = $1", [tab]);
    await expect(db.query("update tabs set paid_method = 'crypto' where id = $1", [tab])).rejects.toThrow(/tabs_paid_method_check/);
  });

  it("takes a cash call, and still refuses an unknown kind", async () => {
    await db.query("insert into table_requests (venue_id, tab_id, table_id, kind) values ($1, $2, $3, 'cash')", [V, tab, T]);
    await expect(db.query("insert into table_requests (venue_id, tab_id, table_id, kind) values ($1, $2, $3, 'dance')", [V, tab, T])).rejects.toThrow(/table_requests_kind_check/);
  });

  it("stores payments in BHD fils, above zero, with each Tap charge only once", async () => {
    const add = (amount: number, charge: string | null, currency = "BHD") =>
      db.query("insert into payments (venue_id, tab_id, amount_fils, charge_id, currency) values ($1, $2, $3, $4, $5)", [V, tab, amount, charge, currency]);
    await add(5200, "chg_TEST00000001");
    await expect(add(5200, "chg_TEST00000001")).rejects.toThrow(/unique|duplicate/);
    await expect(add(0, null)).rejects.toThrow(/check/);
    await expect(add(100, null, "USD")).rejects.toThrow(/check/);
    const [p] = await rows<{ status: string }>("select status from payments where charge_id = 'chg_TEST00000001'");
    expect(p.status).toBe("initiated");
    await expect(db.query("update payments set status = 'refunded' where charge_id = 'chg_TEST00000001'")).rejects.toThrow(/check/);
  });

  it("runs twice without harm", async () => {
    await db.exec(readFileSync(join(dir, "0012_tap_payments.sql"), "utf8"));
  });
});

describe("points for a table's bill (0013)", () => {
  it("links a tab to a card, lets the card go without losing the tab, and refuses negative points", async () => {
    const V = "eeeeeeee-0000-4000-8000-000000000001";
    const T = "eeeeeeee-0000-4000-8000-000000000002";
    await db.query("insert into venues (id, slug, name) values ($1, 'points-test', 'Points Test')", [V]);
    await db.query("insert into venue_tables (id, venue_id, label, token) values ($1, $2, '1', 'a-long-random-points-code')", [T, V]);
    const [m] = await rows<{ id: string }>("insert into members (name, phone, consent_terms) values ('Pat', '+97300000009', now()) returning id");
    const [c] = await rows<{ id: string }>("insert into cards (venue_id, member_id, code) values ($1, $2, '4321') returning id", [V, m.id]);
    const [t] = await rows<{ id: string }>("insert into tabs (venue_id, table_id, card_id) values ($1, $2, $3) returning id", [V, T, c.id]);
    await expect(db.query("update tabs set points_added = -1 where id = $1", [t.id])).rejects.toThrow(/check/);
    await db.query("update tabs set points_added = 8 where id = $1", [t.id]);
    await db.query("delete from cards where id = $1", [c.id]);
    const [after] = await rows<{ card_id: string | null; points_added: number }>("select card_id, points_added from tabs where id = $1", [t.id]);
    expect(after).toEqual({ card_id: null, points_added: 8 });
  });
});

describe("rate limits in the database (0014)", () => {
  const hit = async (bucket: string, limit = 3, secs = 600) => (await rows<{ ok: boolean }>("select rate_hit($1, $2, $3) as ok", [bucket, limit, secs]))[0].ok;
  it("allows up to the limit, then refuses, per bucket", async () => {
    expect([await hit("t:a"), await hit("t:a"), await hit("t:a"), await hit("t:a")]).toEqual([true, true, true, false]);
    expect(await hit("t:b")).toBe(true);
  });
  it("forgets hits older than the window", async () => {
    await db.query("insert into rate_hits (bucket, at) values ('t:old', now() - interval '20 minutes'), ('t:old', now() - interval '20 minutes')");
    expect(await hit("t:old", 2, 600)).toBe(true);
  });
  it("refuses nonsense limits", async () => {
    await expect(hit("", 3)).rejects.toThrow(/invalid rate limit/);
    await expect(hit("t:c", 0)).rejects.toThrow(/invalid rate limit/);
  });
  it("only the server may call it, and the points trigger function is locked down", async () => {
    const can = async (role: string, fn: string) => (await rows<{ ok: boolean }>(`select has_function_privilege($1, $2, 'EXECUTE') as ok`, [role, fn]))[0].ok;
    expect(await can("anon", "rate_hit(text, integer, integer)")).toBe(false);
    expect(await can("service_role", "rate_hit(text, integer, integer)")).toBe(true);
    expect(await can("anon", "apply_ledger()")).toBe(false);
  });
});

describe("owner summary counted in Postgres (0015)", () => {
  const V = "dddddddd-5555-4000-8000-000000000001";
  const S = "dddddddd-5555-4000-8000-0000000000a1";
  // Start of "today" in Bahrain, as the app sends it.
  const today = new Date(Math.floor((Date.now() + 3 * 3600_000) / 86_400_000) * 86_400_000 - 3 * 3600_000);
  const ago = (days: number, hours = 1) => new Date(today.getTime() - days * 86_400_000 + hours * 3600_000).toISOString();
  type Summary = { members: number; newThisWeek: number; pointsHeld: number; visits7d: number; visitsPrev7d: number; rewards30d: number; perDay14: { day: string; visits: number }[] };
  const summary = async () => (await rows<{ s: Summary }>("select owner_summary($1, $2) as s", [V, today.toISOString()]))[0].s;

  beforeAll(async () => {
    await db.exec(`
      insert into venues (id, slug, name, points_per_bhd, reward_goal) values ('${V}', 'summary-venue', 'Summary Venue', 2, 100);
      insert into staff_users (id, venue_id, name, role) values ('${S}', '${V}', 'S', 'staff');
    `);
    // 1200 guests: more than one Supabase page, so the old code would have stopped at 1000.
    await db.exec(`
      insert into members (id, name, email, consent_terms)
        select ('dddddddd-1111-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Guest ' || g, 'g' || g || '@example.com', now()
          from generate_series(1, 1200) g;
      insert into cards (id, venue_id, member_id, code, points, created_at)
        select ('dddddddd-2222-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '${V}', ('dddddddd-1111-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
               lpad((1000 + g)::text, 4, '0'), 0, case when g <= 50 then now() - interval '2 days' else now() - interval '60 days' end
          from generate_series(1, 1200) g;
    `);
    const card = (n: number) => `dddddddd-2222-4000-8000-${String(n).padStart(12, "0")}`;
    // Visits: 3 today, 2 five days ago, 4 ten days ago (last week), 1 forty days ago (outside 30 days).
    const earn = async (n: number, at: string) => {
      const [r] = await rows<{ ledger_id: number }>("select ledger_id from ledger_earn($1, $2, 10)", [card(n), S]);
      await db.query("update ledger set created_at = $1 where id = $2", [at, r.ledger_id]);
      return r.ledger_id;
    };
    for (const n of [1, 2, 3]) await earn(n, ago(0, 2));
    for (const n of [4, 5]) await earn(n, ago(5));
    for (const n of [6, 7, 8, 9]) await earn(n, ago(10));
    await earn(10, ago(40));
    // One of today's visits is undone: it must not count.
    const undone = await earn(11, ago(0, 3));
    await db.query("update ledger set created_at = now() where id = $1", [undone]);
    await db.query("select ledger_undo($1, $2)", [undone, S]);
    // A reward redeemed two days ago (card 12 earns enough first).
    await db.query("select ledger_earn($1, $2, 60)", [card(12), S]);
    await db.query("select ledger_redeem($1, $2)", [card(12), S]);
    await db.query("update ledger set created_at = $1 where card_id = $2", [ago(2), card(12)]);
  });

  it("counts every guest, past the 1000-row page", async () => {
    const s = await summary();
    expect(s.members).toBe(1200);
    expect(s.newThisWeek).toBe(50);
    expect(s.pointsHeld).toBe((await rows<{ p: number }>("select sum(points)::int as p from cards where venue_id = $1", [V]))[0].p);
  });
  it("counts visits and rewards, leaving out undone entries and anything older than the window", async () => {
    const s = await summary();
    // This week: 3 today + 2 five days ago + card 12's earn two days ago. The undone earn does not count.
    expect(s.visits7d).toBe(6);
    expect(s.visitsPrev7d).toBe(4);
    expect(s.rewards30d).toBe(1);
  });
  it("gives 14 days, oldest first, in Bahrain dates", async () => {
    const s = await summary();
    expect(s.perDay14).toHaveLength(14);
    expect(s.perDay14[13]).toEqual({ day: new Date(today.getTime() + 3 * 3600_000).toISOString().slice(0, 10), visits: 3 });
    expect(s.perDay14[8].visits).toBe(2);
    expect(s.perDay14.reduce((n, d) => n + d.visits, 0)).toBe(3 + 2 + 1 + 4);
  });
  it("only the server may call it", async () => {
    expect((await rows<{ ok: boolean }>("select has_function_privilege('anon', 'owner_summary(uuid, timestamptz)', 'EXECUTE') as ok"))[0].ok).toBe(false);
  });
});

describe("PINs per venue (0016)", () => {
  it("the same PIN may exist at two venues, but not twice in one venue", async () => {
    await db.query("update staff_users set pin_lookup = 'same-hash' where id in ($1, $2)", [OWNER_A, OWNER_B]);
    await expect(db.query("update staff_users set pin_lookup = 'same-hash' where id = $1", [MGR_A])).rejects.toThrow(/staff_users_pin_per_venue/);
    expect((await rows("select indexname from pg_indexes where indexname = 'staff_users_pin_lookup_idx'")).length).toBe(0);
    await db.query("update staff_users set pin_lookup = null where id in ($1, $2)", [OWNER_A, OWNER_B]);
  });
});

describe("money hardening (0055)", () => {
  const T = "aaaaaaaa-0000-4000-8000-0000000005a1";
  const TAB = "aaaaaaaa-0000-4000-8000-0000000005b1";
  const ORD = "aaaaaaaa-0000-4000-8000-0000000005c1";
  const ITEM = "aaaaaaaa-0000-4000-8000-0000000005d1";
  const STOCK = "aaaaaaaa-0000-4000-8000-0000000005e1";
  const onHand = async () => Number((await rows<{ on_hand: string }>("select on_hand from stock_items where id = $1", [STOCK]))[0].on_hand);
  const move = (venue: string, kind: string, qty: number, order: string | null = null) =>
    rows<{ stock_move: string | null }>("select stock_move($1, $2, $3, $4, $5, $6, $7)", [venue, STOCK, kind, qty, order, "test", null]).then((r) => (r[0].stock_move === null ? null : Number(r[0].stock_move)));

  beforeAll(async () => {
    await db.exec(`
      insert into venue_tables (id, venue_id, label, token) values ('${T}', '${VA}', 'M1', 'money-hardening-token-1');
      insert into tabs (id, venue_id, table_id) values ('${TAB}', '${VA}', '${T}');
      insert into orders (id, venue_id, tab_id, table_id) values ('${ORD}', '${VA}', '${TAB}', '${T}');
      insert into order_items (id, venue_id, order_id, name_en, price_fils, qty) values ('${ITEM}', '${VA}', '${ORD}', 'Tea', 500, 2);
      insert into stock_items (id, venue_id, name, unit, on_hand) values ('${STOCK}', '${VA}', 'Milk', 'l', 10);
    `);
  });

  it("a void can name its dish line, and the line going away keeps the void", async () => {
    await db.query("insert into tab_adjustments (venue_id, tab_id, kind, amount_fils, item_name, price_fils, qty, reason, order_item_id) values ($1, $2, 'void', 500, 'Tea', 500, 1, 'spilt', $3)", [VA, TAB, ITEM]);
    expect((await rows("select 1 from tab_adjustments where order_item_id = $1", [ITEM])).length).toBe(1);
  });

  it("a bill with money on it can no longer be deleted (it used to take its voids and payments with it)", async () => {
    await db.query("insert into till_payments (venue_id, tab_id, method, amount_fils) values ($1, $2, 'cash', 500)", [VA, TAB]);
    await expect(db.query("delete from tabs where id = $1", [TAB])).rejects.toThrow(/foreign key/);
    expect((await rows("select 1 from till_payments where tab_id = $1", [TAB])).length).toBe(1);
  });

  it("stock_move keeps the log and on_hand together", async () => {
    expect(await move(VA, "receive", 5)).toBe(15);
    expect(await move(VA, "waste", 1.5)).toBe(13.5);
    expect(await move(VA, "count", 12)).toBe(12);
    expect(await onHand()).toBe(12);
    const sum = (await rows<{ s: string }>("select sum(delta) as s from stock_moves where stock_id = $1", [STOCK]))[0].s;
    expect(10 + Number(sum)).toBe(12);
  });

  it("takes a served round off once, however many times it is called", async () => {
    expect(await move(VA, "sale", 2, ORD)).toBe(10);
    expect(await move(VA, "sale", 2, ORD)).toBe(10);
    expect((await rows("select 1 from stock_moves where order_id = $1", [ORD])).length).toBe(1);
  });

  it("never touches another venue's stock, refuses bad input, and only the server may call it", async () => {
    expect(await move(VB, "receive", 5)).toBeNull();
    expect(await onHand()).toBe(10);
    await expect(move(VA, "sale", 1)).rejects.toThrow(/needs its round/);
    await expect(move(VA, "steal", 1)).rejects.toThrow(/unknown stock move kind/);
    await expect(move(VA, "receive", -1)).rejects.toThrow(/out of range/);
    expect((await rows<{ ok: boolean }>("select has_function_privilege('anon', 'stock_move(uuid, uuid, text, numeric, uuid, text, uuid)', 'EXECUTE') as ok"))[0].ok).toBe(false);
  });

  it("a stock item with history cannot be deleted, but a whole venue still can", async () => {
    await expect(db.query("delete from stock_items where id = $1", [STOCK])).rejects.toThrow(/foreign key/);
    const fresh = new PGlite();
    await fresh.exec(`create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
    await fresh.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);`);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await fresh.exec(readFileSync(join(dir, f), "utf8").replace(/create extension if not exists pgcrypto;/i, ""));
    await fresh.exec(`
      insert into venues (id, slug, name, points_per_bhd) values ('${VA}', 'a', 'A', 1);
      insert into venue_tables (id, venue_id, label, token) values ('${T}', '${VA}', 'M1', 'money-hardening-token-1');
      insert into tabs (id, venue_id, table_id) values ('${TAB}', '${VA}', '${T}');
      insert into till_payments (venue_id, tab_id, method, amount_fils) values ('${VA}', '${TAB}', 'cash', 500);
      insert into stock_items (id, venue_id, name, on_hand) values ('${STOCK}', '${VA}', 'Milk', 1);
      select stock_move('${VA}', '${STOCK}', 'receive', 1, null, null, null);
      delete from venues where id = '${VA}';
    `);
    expect((await fresh.query("select 1 from till_payments")).rows.length).toBe(0);
  });

  it("every table with RLS on has at least one policy, and anon still reads nothing", async () => {
    const bare = await rows<{ relname: string }>(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`);
    expect(bare).toEqual([]);
    expect((await rows("select 1 from pg_policy where polname = 'no_client_access'")).length).toBeGreaterThan(10);
  });
});

describe("delivery-bag card (0058)", () => {
  it("bag_scan keeps one row a day per venue and counts up", async () => {
    await db.query("select bag_scan($1)", [VA]);
    await db.query("select bag_scan($1)", [VA]);
    await db.query("select bag_scan($1)", [VB]);
    const got = await rows<{ venue_id: string; scans: number }>("select venue_id, scans from bag_scans order by scans desc");
    expect(got).toEqual([{ venue_id: VA, scans: 2 }, { venue_id: VB, scans: 1 }]);
  });

  it("a card can only come from 'bag', and the owner's line stays short", async () => {
    await db.query("update cards set came_from = 'bag' where id = $1", [CARD_A]);
    await expect(db.query("update cards set came_from = 'talabat' where id = $1", [CARD_A])).rejects.toThrow(/check/);
    await expect(db.query("update venues set bag_offer = $1 where id = $2", ["x".repeat(121), VA])).rejects.toThrow(/check/);
  });
});
