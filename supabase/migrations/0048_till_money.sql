-- 0048: the till's money, so the venue can run without its old POS (Al Roshinah replacing INVO, 2026-12-13).
--
-- * venues: VAT and the receipt. vat_rate_bp is the VAT rate in hundredths of a percent (Bahrain 10% = 1000); null =
--   bills show no VAT line. prices_include_vat: menu prices already include VAT (true) or VAT is added on top (false).
--   vat_number, receipt_header (legal name, address) and receipt_footer are printed on the receipt. till_features
--   switches the till's modules off one by one (lib/till/features.ts).
-- * tab_adjustments: a discount (an amount or a percent of the bill) or a voided dish, always with a reason and the
--   manager or owner who allowed it. Taking one back sets removed_at; nothing is deleted, so the owner sees every one.
-- * shifts: the cashier's shift (the "Z"). Opened with the cash float, closed with the counted cash; z_no runs per venue.
--   One open shift per venue at a time.
-- * till_payments: money taken at the till for a tab: cash, card machine, BenefitPay, or the delivery app. Several per
--   tab, so a bill can be split or part paid. tendered_fils = the cash the guest handed over (the change is worked out).
-- * cash_moves: cash put in or taken out of the drawer during a shift (a supplier paid in cash, change brought in).
-- * tabs: receipt_no (running per venue, given when the bill is closed), and the bill as it was when closed
--   (total_fils, discount_fils, vat_fils), and the shift it was closed in.
-- Money is integer fils (BHD 1.500 = 1500). The app works without this migration: the till then has no VAT, discounts,
-- split payments or shifts, exactly as before.
-- Safe to run twice. Run after 0047, on the client's OWN database, after a backup.

alter table venues add column if not exists vat_rate_bp integer;
alter table venues add column if not exists prices_include_vat boolean not null default true;
alter table venues add column if not exists vat_number text;
alter table venues add column if not exists receipt_header text;
alter table venues add column if not exists receipt_footer text;
-- Which till modules are on (lib/till/features.ts), e.g. {"discounts": false}. Null or a missing key = on.
alter table venues add column if not exists till_features jsonb;
do $$ begin
  alter table venues add constraint venues_vat_rate_check check (vat_rate_bp is null or vat_rate_bp between 0 and 5000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table venues add constraint venues_receipt_text_check check (
    (vat_number is null or length(vat_number) between 1 and 30)
    and (receipt_header is null or length(receipt_header) <= 300)
    and (receipt_footer is null or length(receipt_footer) <= 300));
exception when duplicate_object then null; end $$;

create table if not exists shifts (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null references venues(id) on delete cascade,
  z_no             integer not null check (z_no > 0),
  opened_at        timestamptz not null default now(),
  opened_by        uuid references staff_users(id) on delete set null,
  float_fils       integer not null default 0 check (float_fils between 0 and 10000000),
  closed_at        timestamptz,
  closed_by        uuid references staff_users(id) on delete set null,
  counted_cash_fils integer check (counted_cash_fils is null or counted_cash_fils between 0 and 100000000),
  note             text check (note is null or length(note) <= 300),
  unique (venue_id, z_no)
);
create unique index if not exists shifts_one_open on shifts (venue_id) where closed_at is null;
alter table shifts enable row level security;

create table if not exists tab_adjustments (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references venues(id) on delete cascade,
  tab_id      uuid not null references tabs(id) on delete cascade,
  kind        text not null check (kind in ('discount', 'void')),
  amount_fils integer check (amount_fils is null or amount_fils between 1 and 10000000),
  percent_bp  integer check (percent_bp is null or percent_bp between 1 and 10000),
  item_name   text check (item_name is null or length(item_name) between 1 and 120),
  price_fils  integer check (price_fils is null or price_fils >= 0),
  qty         integer check (qty is null or qty between 1 and 99),
  reason      text not null check (length(reason) between 3 and 200),
  staff_id    uuid references staff_users(id) on delete set null,
  approved_by uuid references staff_users(id) on delete set null,
  removed_at  timestamptz,
  removed_by  uuid references staff_users(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- A discount is an amount or a percent, never both. A void names the dish, its price and how many.
  check ((kind = 'discount' and ((amount_fils is null) <> (percent_bp is null)) and item_name is null)
      or (kind = 'void' and percent_bp is null and amount_fils is not null and item_name is not null and price_fils is not null and qty is not null))
);
create index if not exists tab_adjustments_tab_idx on tab_adjustments (tab_id);
create index if not exists tab_adjustments_venue_idx on tab_adjustments (venue_id, created_at desc);
alter table tab_adjustments enable row level security;

create table if not exists till_payments (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references venues(id) on delete cascade,
  tab_id        uuid not null references tabs(id) on delete cascade,
  shift_id      uuid references shifts(id) on delete set null,
  method        text not null check (method in ('cash', 'card', 'benefit', 'talabat', 'keeta')),
  amount_fils   integer not null check (amount_fils between 1 and 10000000),
  tendered_fils integer check (tendered_fils is null or tendered_fils between 1 and 10000000),
  staff_id      uuid references staff_users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists till_payments_tab_idx on till_payments (tab_id);
create index if not exists till_payments_venue_idx on till_payments (venue_id, created_at desc);
alter table till_payments enable row level security;

create table if not exists cash_moves (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references venues(id) on delete cascade,
  shift_id    uuid not null references shifts(id) on delete cascade,
  kind        text not null check (kind in ('in', 'out')),
  amount_fils integer not null check (amount_fils between 1 and 10000000),
  reason      text not null check (length(reason) between 3 and 200),
  staff_id    uuid references staff_users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists cash_moves_shift_idx on cash_moves (shift_id);
alter table cash_moves enable row level security;

alter table tabs add column if not exists receipt_no integer;
alter table tabs add column if not exists total_fils integer;
alter table tabs add column if not exists discount_fils integer;
alter table tabs add column if not exists vat_fils integer;
alter table tabs add column if not exists shift_id uuid references shifts(id) on delete set null;
create unique index if not exists tabs_receipt_no on tabs (venue_id, receipt_no) where receipt_no is not null;
