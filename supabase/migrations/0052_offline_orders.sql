-- 0052: the offline till (Al Roshinah replacing INVO, 2026-12-13).
--
-- When the internet drops, the till keeps taking orders on the tablet and sends them when it is back. Each round carries
-- the tablet's own reference for it (client_ref), so a round sent twice (a retry after a timeout, or the queue sent
-- again) is placed once. Additive only. Safe to run twice. Run after 0051, on the client's OWN database, after a backup.

alter table orders add column if not exists client_ref text;
do $$ begin
  alter table orders add constraint orders_client_ref_check check (client_ref is null or length(client_ref) between 8 and 64);
exception when duplicate_object then null; end $$;
create unique index if not exists orders_client_ref_once on orders (venue_id, client_ref) where client_ref is not null;
