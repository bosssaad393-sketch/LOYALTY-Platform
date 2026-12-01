-- 0039: why staff cancelled a round.
--
-- * orders.cancel_reason: the reason the staff member gave when cancelling (the till asks for one before it cancels).
--   Empty for a round the guest took back themselves, and for rounds cancelled before this migration.
-- The app works without the column: the round is still cancelled, and the reason is kept in the activity log.
-- Safe to run twice. Run after 0038, on the client's OWN database, after a backup.

alter table orders add column if not exists cancel_reason text check (cancel_reason is null or length(cancel_reason) between 1 and 200);
