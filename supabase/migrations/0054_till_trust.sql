-- 0054: a till the owner can trust with the money (2026-12-15, from the 14 Dec audit).
--
-- * tabs.money_lock_at: a short lock on one bill while money is taken on it (Paid, part payment). A double tap, or two
--   tablets at once, can no longer record the same cash twice or take more than the bill. A lock older than 30 seconds
--   (a till that lost its connection mid-payment) is taken over.
-- * tabs.vat_rate_bp, tabs.prices_include_vat: the VAT rule the bill was closed with, so a reprinted receipt always shows
--   the VAT that was charged, even after the venue changes its VAT settings.
-- Additive only. Safe to run twice. Run after 0053, on the client's OWN database, after a backup.

alter table tabs add column if not exists money_lock_at timestamptz;
alter table tabs add column if not exists vat_rate_bp integer check (vat_rate_bp is null or vat_rate_bp between 0 and 10000);
alter table tabs add column if not exists prices_include_vat boolean;
