-- A guest can ask to pay by card at the table: the cashier sends someone with the card machine (Saad, 2026-12-08).
alter table table_requests drop constraint if exists table_requests_kind_check;
alter table table_requests add constraint table_requests_kind_check check (kind in ('coal', 'waiter', 'bill', 'cash', 'reward', 'machine'));
