-- 0050: reservations on the till (Al Roshinah replacing INVO, 2026-12-13).
--
-- The old POS had "Reserve" on a table and a reservations calendar. This builds on the booking requests of 0028
-- instead of a second list, so a guest's request from the guest page and a phone booking staff take at the till are
-- one diary:
-- * bookings.source: 'guest' (asked on the guest page, as before) or 'staff' (taken at the till, confirmed at once).
-- * bookings.table_id: the table held for it (optional). The till shows "Reserved 20:00" on that table.
-- * bookings.seated_at and two new states: 'seated' (the guests arrived and sat) and 'no_show' (they never came).
-- Additive only. Safe to run twice. Run after 0049, on the client's OWN database, after a backup.

alter table bookings add column if not exists source text not null default 'guest';
alter table bookings add column if not exists table_id uuid references venue_tables(id) on delete set null;
alter table bookings add column if not exists seated_at timestamptz;
do $$ begin
  alter table bookings add constraint bookings_source_check check (source in ('guest', 'staff'));
exception when duplicate_object then null; end $$;

-- The states 0028 allowed, plus seated and no_show.
alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add constraint bookings_status_check
  check (status in ('pending', 'confirmed', 'declined', 'cancelled', 'seated', 'no_show'));

create index if not exists bookings_table_idx on bookings (venue_id, table_id, at) where table_id is not null;
