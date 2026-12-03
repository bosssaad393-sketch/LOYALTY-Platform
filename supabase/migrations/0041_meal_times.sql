-- Breakfast and lunch menus. A section belongs to one meal ('breakfast' or 'lunch') or to the whole day ('all').
-- A venue with meal_times = {"breakfast":"06:00","lunch":"12:00"} (Bahrain time) shows guests the breakfast sections
-- until lunch time and the lunch sections from then on. No meal_times = every section all day, as before.
alter table menu_categories add column if not exists meal text not null default 'all';
alter table menu_categories drop constraint if exists menu_categories_meal_check;
alter table menu_categories add constraint menu_categories_meal_check check (meal in ('all', 'breakfast', 'lunch'));
alter table venues add column if not exists meal_times jsonb;
