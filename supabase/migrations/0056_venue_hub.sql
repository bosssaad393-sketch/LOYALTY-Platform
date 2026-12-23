-- 0056: the venue hub (Al Roshinah, 2026-12-18: "can we genuinely make our POS offline as most businesses do?").
--
-- A small program on the venue's own PC (hub/ in this repository). The tills and waiter handhelds on the venue's Wi-Fi
-- talk to it; it talks to the cloud. When the internet is down it takes rounds, served taps and paid bills itself,
-- prints them on the kitchen, bar and receipt printers, and sends everything up when the internet is back.
-- * venue_hubs: one row per hub. The hub signs in with a long random key; only its SHA-256 is kept here. The owner can
--   switch a hub off (revoked_at).
-- * hub_applied: every step the hub sent, by the hub's own reference, so a step sent twice is applied once, and what
--   became of it (applied, or refused and why) for the owner to check.
-- Additive only. Safe to run twice. Run after 0055, on the client's OWN database, after a backup.

create table if not exists venue_hubs (
  id           uuid primary key default gen_random_uuid(),
  venue_id     uuid not null references venues(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 40),
  token_hash   text not null unique check (length(token_hash) = 64),
  created_by   uuid references staff_users(id) on delete set null,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists venue_hubs_venue_idx on venue_hubs (venue_id);

create table if not exists hub_applied (
  venue_id   uuid not null references venues(id) on delete cascade,
  ref        text not null check (length(ref) between 8 and 64),
  hub_id     uuid references venue_hubs(id) on delete set null,
  kind       text not null check (kind in ('round', 'serve', 'close')),
  result     text not null check (length(result) between 1 and 200),
  happened_at timestamptz not null,
  applied_at timestamptz not null default now(),
  primary key (venue_id, ref)
);
create index if not exists hub_applied_venue_idx on hub_applied (venue_id, applied_at desc);

alter table venue_hubs enable row level security;
alter table hub_applied enable row level security;
do $$
declare t text;
begin
  foreach t in array array['venue_hubs', 'hub_applied'] loop
    if not exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass) then
      execute format('create policy no_client_access on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', t);
    end if;
  end loop;
end $$;
