-- 0035: who answered each round, for the owner's response times per staff member.
--
-- * orders.accepted_by / ready_by / served_by: the staff member who pressed Accept, Ready and Served on the table
--   board. Empty for rounds from before this migration, which the per-staff report simply leaves out.
--   (table_requests.handled_by and orders.created_by have noted the person since 0010.)
-- The app works without these columns: it then saves the same change without the name. Nothing is deleted when a
-- staff member is removed: their rounds stay, without a name.
-- Safe to run twice. Run after 0034, on the client's OWN database, after a backup.

alter table orders add column if not exists accepted_by uuid references staff_users(id) on delete set null;
alter table orders add column if not exists ready_by    uuid references staff_users(id) on delete set null;
alter table orders add column if not exists served_by   uuid references staff_users(id) on delete set null;
