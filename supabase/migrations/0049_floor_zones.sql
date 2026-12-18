-- 0049: the floor plan, as the venue's old POS had it (Al Roshinah replacing INVO, 2026-12-13).
--
-- * venue_tables: the zone a table is in (Lounge, Outdoor, Room, VIP...), how many seats, its shape, and where it
--   stands on the floor plan (a grid cell, column pos_x and row pos_y). All optional: without them the till shows the
--   tables as before (inside first, then the "O-" outside tables).
-- * tabs: the bill's name (the guest's name or a number staff call it by) and how many guests sit at it.
-- Additive only. Safe to run twice. Run after 0048, on the client's OWN database, after a backup.

alter table venue_tables add column if not exists zone text;
alter table venue_tables add column if not exists seats smallint;
alter table venue_tables add column if not exists shape text;
alter table venue_tables add column if not exists pos_x smallint;
alter table venue_tables add column if not exists pos_y smallint;
do $$ begin
  alter table venue_tables add constraint venue_tables_floor_check check (
    (zone is null or length(zone) between 1 and 30)
    and (seats is null or seats between 1 and 99)
    and (shape is null or shape in ('square', 'round', 'long'))
    and (pos_x is null or pos_x between 0 and 39)
    and (pos_y is null or pos_y between 0 and 39));
exception when duplicate_object then null; end $$;

alter table tabs add column if not exists guest_name text;
alter table tabs add column if not exists covers smallint;
do $$ begin
  alter table tabs add constraint tabs_name_covers_check check (
    (guest_name is null or length(guest_name) between 1 and 40)
    and (covers is null or covers between 1 and 99));
exception when duplicate_object then null; end $$;
