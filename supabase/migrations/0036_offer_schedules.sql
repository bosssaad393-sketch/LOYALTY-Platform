-- 0036: offers that repeat by themselves on chosen weekdays (the "slow day" offer).
--
-- * offer_schedules: the owner writes an offer once and picks the weekdays (0 = Sunday ... 6 = Saturday, Bahrain
--   time) and the group of guests. The daily job (api/cron/daily) sends it through the same sender as an offer sent
--   by hand, so it reaches only guests who agreed to offers and shows in the list of sent offers.
-- * last_sent_on: the Bahrain date it last went out. The job claims the day with a conditional update before it
--   sends, so running the job twice in a day sends nothing twice.
-- * last_recipients: how many guests the last send was addressed to (0 when nobody was in the group that day).
-- The app works without this table: the owner's screen then shows no schedules and the daily job skips them.
-- Safe to run twice. Run after 0035, on the client's OWN database, after a backup.

create table if not exists offer_schedules (
  id              uuid primary key default gen_random_uuid(),
  venue_id        uuid not null references venues(id) on delete cascade,
  message         text not null check (length(message) between 1 and 190),
  segment         text not null default 'all' check (segment in ('all', 'quiet', 'regulars', 'new')),
  weekdays        smallint[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  enabled         boolean not null default true,
  created_by      uuid references staff_users(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_sent_on    date not null default '1970-01-01',
  last_recipients integer not null default 0
);
create index if not exists offer_schedules_venue_idx on offer_schedules(venue_id, created_at);
-- Server only, like every other table: no policy, so the public key reads nothing.
alter table offer_schedules enable row level security;
