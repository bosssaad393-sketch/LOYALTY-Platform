-- 0061: each team member's own screen (Saad, 2026-12-21: "put a different PIN so you know it's Sunmi immediately").
-- A PIN whose person has home_screen set opens that screen straight after sign-in: the waiter handheld (Sunmi V2s),
-- the till, the kitchen or supplies. Null = the device's own link (?go=...) or the "Which screen is this device?" chooser.
-- Additive only. Safe to run twice. Run after 0060.

alter table staff_users add column if not exists home_screen text;
do $$
begin
  alter table staff_users add constraint staff_users_home_screen_check check (home_screen is null or home_screen in ('till', 'kitchen', 'waiter', 'stock'));
exception when duplicate_object then null;
end $$;
