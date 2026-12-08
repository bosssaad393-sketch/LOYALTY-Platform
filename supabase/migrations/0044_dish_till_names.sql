-- The dish as the venue's own till (e.g. Invo) names it, and the till's button group. Staff only; guests never see it.
alter table menu_items add column if not exists pos_name text;
alter table menu_items add column if not exists pos_group text;
