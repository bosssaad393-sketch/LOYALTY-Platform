-- A review knows the bill it came from (so the owner sees what was ordered), and a guest without a card may leave a
-- name and mobile so the manager can make it right (Saad, 2026-12-11). Both optional.
alter table feedback add column if not exists tab_id uuid references tabs(id) on delete set null;
alter table feedback add column if not exists contact_name text;
alter table feedback add column if not exists contact_phone text;
