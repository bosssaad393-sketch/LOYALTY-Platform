-- 0046: pick-up and delivery-app orders taken at the till.
--
-- Staff take an order that is not for a table: a guest collecting at the counter (pick-up), or an order that came in on
-- Talabat's or Keeta's own device and is keyed in here. Each gets its own hidden "table": a venue_tables row with
-- kind 'away' and active = false, so it never shows in the table lists, the QR kit or the move targets. Its rounds, the
-- board, the till and the reports then work exactly as for a table.
--
-- * venue_tables.kind: 'table' (every existing row) or 'away'.
-- * away_orders: where the order came from (pickup, talabat, keeta), our running number, the app's own order number,
--   and the guest's name, phone and a note when staff type them. Only the server (service role) reads it.
-- * tabs.paid_method also takes 'talabat' and 'keeta': the app collects the money, so the report keeps it apart.
-- The app works without this migration: the till then offers no pick-up or delivery order.
-- Safe to run twice. Run after 0045, on the client's OWN database, after a backup.

alter table venue_tables add column if not exists kind text not null default 'table';
do $$ begin
  alter table venue_tables add constraint venue_tables_kind_check check (kind in ('table', 'away'));
exception when duplicate_object then null; end $$;

create table if not exists away_orders (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references venues(id) on delete cascade,
  table_id   uuid not null unique references venue_tables(id) on delete cascade,
  channel    text not null check (channel in ('pickup', 'talabat', 'keeta')),
  no         integer not null check (no > 0),
  ref        text check (ref is null or length(ref) between 1 and 30),
  name       text check (name is null or length(name) between 1 and 60),
  phone      text check (phone is null or length(phone) between 6 and 20),
  note       text check (note is null or length(note) <= 200),
  created_by uuid references staff_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (venue_id, channel, no)
);
create index if not exists away_orders_venue_idx on away_orders (venue_id, created_at desc);
alter table away_orders enable row level security;

alter table tabs drop constraint if exists tabs_paid_method_check;
alter table tabs add constraint tabs_paid_method_check check (paid_method in ('cash', 'card', 'benefit', 'tap', 'mixed', 'talabat', 'keeta'));
