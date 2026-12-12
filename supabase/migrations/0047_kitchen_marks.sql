-- The kitchen screen (/staff/kitchen, 2026-12-12): the cook ticks each dish when it is made. A round turns "ready" for the
-- waiters once every dish on it is ticked, so the bar and the kitchen can each finish their own part of the same round.
-- Additive only; a database without it still runs the kitchen screen, with "Ready" per round instead of per dish.
alter table order_items add column if not exists done_at timestamptz;
alter table order_items add column if not exists done_by uuid references staff_users(id) on delete set null;
