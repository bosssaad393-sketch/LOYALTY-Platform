-- 0065: supplies made useful for buying (Al Roshinah, 22 Dec 2026).
-- * category: which shelf it belongs to (kitchen, drinks, shisha, cleaning, packaging, other), for the filter chips.
-- * supplier: who the venue buys it from, so the shopping list is grouped per supplier.
-- * cost_fils: what the venue pays, per piece or pack, per kilogram (items counted in g/kg) or per litre (ml/l).
-- * par: "order up to": the shopping list asks for par minus what is on the shelf.
-- Additive only. Safe to run twice. Items without these keep working as before.
alter table stock_items add column if not exists category text check (category is null or category in ('kitchen', 'drinks', 'shisha', 'cleaning', 'packaging', 'other'));
alter table stock_items add column if not exists supplier text check (supplier is null or length(supplier) between 1 and 60);
alter table stock_items add column if not exists cost_fils integer check (cost_fils is null or cost_fils between 0 and 100000000);
alter table stock_items add column if not exists par numeric check (par is null or (par >= 0 and par <= 1000000));
