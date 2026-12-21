-- 0060: how often guests use the table games (/games, opened from the guest page), so the owner can decide whether to keep them.
--   * One row per game played or abandoned (kind 'play'), plus one per time the games menu is opened (kind 'open').
--   * Nothing about the guest: no name, phone, card or address. The table is kept only to say which table played.
--   * Written by the server only (/api/games/log, rate limited); read by the owner dashboard (Games screen).
-- Independent of the till migrations: safe to apply on its own, in any order. Apply BEFORE the code goes live.

create table if not exists game_events (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  table_id uuid references venue_tables(id) on delete set null,
  kind text not null check (kind in ('open', 'play')),
  game text not null check (game in ('lobby', 'xo', 'dom', 'bal', 'bj')),
  seconds integer not null default 0 check (seconds between 0 and 7200),
  outcome text not null check (outcome in ('open', 'finished', 'left')),
  lang text not null default 'en' check (lang in ('en', 'ar')),
  created_at timestamptz not null default now()
);

create index if not exists game_events_venue_created on game_events (venue_id, created_at desc);

alter table game_events enable row level security;

-- Same rule as every other table (0055): the server writes it, browsers get nothing.
drop policy if exists no_client_access on public.game_events;
create policy no_client_access on public.game_events as restrictive for all to anon, authenticated using (false) with check (false);
