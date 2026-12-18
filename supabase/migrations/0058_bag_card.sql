-- 0058: the delivery-bag card (Saad, 18 Dec 2026). A small card in every Talabat or Keeta bag with a QR to the venue's
-- own join page, so delivery guests become the venue's own guests. Counts: scans per day, guests who joined from a bag,
-- and how many of them came back (their card's visits). Additive only.

-- Scans per venue per day: one row a day at most, however many scans (no guest data, nothing per phone).
create table if not exists bag_scans (
  venue_id uuid not null references venues(id) on delete cascade,
  day      date not null,
  scans    integer not null default 0 check (scans >= 0),
  primary key (venue_id, day)
);

-- Where a card came from. Only 'bag' for now; null = everything else (the till, a table, the counter QR).
alter table cards add column if not exists came_from text check (came_from is null or came_from in ('bag'));
create index if not exists cards_came_from_idx on cards (venue_id, came_from) where came_from is not null;

-- The owner's own line printed on the card (an offer in their words, or empty). Never made up by the app.
alter table venues add column if not exists bag_offer text check (bag_offer is null or length(bag_offer) <= 120);

-- One scan, in one step (no read-then-write race). Server only.
create or replace function bag_scan(p_venue uuid) returns void
language sql security definer set search_path = public as $$
  insert into bag_scans (venue_id, day, scans) values (p_venue, (now() at time zone 'Asia/Bahrain')::date, 1)
  on conflict (venue_id, day) do update set scans = bag_scans.scans + 1;
$$;
revoke all on function bag_scan(uuid) from public, anon, authenticated;
grant execute on function bag_scan(uuid) to service_role;

alter table bag_scans enable row level security;
do $$
begin
  if not exists (select 1 from pg_policy where polrelid = 'public.bag_scans'::regclass) then
    create policy no_client_access on public.bag_scans as restrictive for all to anon, authenticated using (false) with check (false);
  end if;
end $$;
