-- 0062: friend play for the table games. Two guests at a table play XO on their own phones through a short room code.
--   * One row per room: a 4-letter code, the board, whose turn, a version number. Nothing about the guests (no name, phone, card).
--   * Each player holds a random token in their own phone to prove which seat is theirs; the tokens are never sent to the other phone.
--   * Written and read by the server only (/api/games/room). Rooms older than 6 hours are deleted when a new room is made.
-- Independent of the till migrations: safe to apply on its own. Apply BEFORE the code goes live.

create table if not exists game_rooms (
  code text primary key check (code ~ '^[A-Z]{4}$'),
  venue_id uuid not null references venues(id) on delete cascade,
  game text not null default 'xo' check (game in ('xo')),
  state jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists game_rooms_updated on game_rooms (updated_at);

alter table game_rooms enable row level security;

drop policy if exists no_client_access on public.game_rooms;
create policy no_client_access on public.game_rooms as restrictive for all to anon, authenticated using (false) with check (false);
