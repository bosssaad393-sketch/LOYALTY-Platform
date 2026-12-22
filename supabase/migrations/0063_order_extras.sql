-- 0063: extras as data, shared extra groups, dish set-up, seats and Hold & Fire (Al Roshinah POS ideas, 2026-12-22).
--
-- * option_groups: a group of options the owner builds once ("Breakfast add-ons: Honey, Jam, Labneh") and puts on many
--   dishes. multi = add-ons (any number up to max_pick); otherwise "choose one". min_pick 0 = optional.
--   options = the same shape as menu_items.choices (0043): [{"en","ar","fils","no","max","size","cat","use"}].
-- * menu_items.setup: the dish's shared groups, its "add a drink?" prompt and its allergens:
--   {"groups": [uuid...], "prompt": {"en","ar","ids": [uuid...]}, "allergens": ["nuts", ...]}.
-- * order_items.options: the options a line was ordered with, as data (name en/ar, fils, qty, no, size, station, stock
--   use), so reports, stock and tickets can count them. The note text still carries them for older screens.
-- * order_items.seat: the seat at the table a dish is for (staff, optional).
-- * orders.held: a round kept back (mains held while starters go); the kitchen sees it greyed until staff press Fire.
-- Additive only. Safe to run twice. Old dishes with 0043 choices keep working unchanged.

create table if not exists option_groups (
  id         uuid primary key default gen_random_uuid(),
  venue_id   uuid not null references venues(id) on delete cascade,
  name_en    text not null check (length(name_en) between 1 and 60),
  name_ar    text check (name_ar is null or length(name_ar) <= 60),
  multi      boolean not null default true,
  min_pick   smallint not null default 0 check (min_pick between 0 and 20),
  max_pick   smallint check (max_pick is null or max_pick between 1 and 20),
  options    jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  sort       bigint not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists option_groups_venue_idx on option_groups (venue_id, sort);

alter table menu_items add column if not exists setup jsonb;
alter table order_items add column if not exists options jsonb;
alter table order_items add column if not exists seat smallint check (seat is null or seat between 1 and 30);
alter table orders add column if not exists held boolean not null default false;

alter table option_groups enable row level security;
drop policy if exists no_client_access on public.option_groups;
create policy no_client_access on public.option_groups as restrictive for all to anon, authenticated using (false) with check (false);
