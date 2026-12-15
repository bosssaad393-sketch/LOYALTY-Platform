-- 0040: any guest at a table can send the manager a private rating and a note, not only card holders.
--
-- * feedback.card_id may be empty: a guest without a card.
-- * feedback.table_label: the table the note was sent from, as printed on its card ("7", "O-12"), when known.
-- Feedback stays private: it is shown only in the owner's dashboard, never to other guests.
-- Safe to run twice. Run after 0039, on the client's OWN database, after a backup.

alter table feedback alter column card_id drop not null;
alter table feedback add column if not exists table_label text check (table_label is null or length(table_label) <= 20);
