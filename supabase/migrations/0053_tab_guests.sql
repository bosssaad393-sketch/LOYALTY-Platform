-- 0053: more than one guest card on one bill ("It's on me", 2026-12-15).
--
-- A table's bill was linked to the first guest card seen on it (0013), so friends at the same table lost their visit or
-- points when one of them paid for everyone. Each further guest card seen on the open bill (the guest scanned the table's
-- QR on their own phone, or the cashier added them by mobile number) is now listed here. When the bill is paid, every
-- card on it is counted: a visit each at a visit-card venue, an equal share of the bill's points at a points venue.
-- tabs.card_id stays the first card, so everything that reads it keeps working.
-- Additive only. Safe to run twice. Run after 0052, on the client's OWN database, after a backup.

create table if not exists tab_guests (
  venue_id uuid not null references venues(id) on delete cascade,
  tab_id uuid not null references tabs(id) on delete cascade,
  card_id uuid not null references cards(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (tab_id, card_id)
);
create index if not exists tab_guests_venue_idx on tab_guests (venue_id, tab_id);

alter table tab_guests enable row level security;
