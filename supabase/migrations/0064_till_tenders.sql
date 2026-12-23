-- 0064: the till's payment screen (Al Roshinah, 22 Dec 2026).
-- * More ways to pay: voucher and gift card (a code with a balance, issued by the owner), debt (a named guest's
--   account, paid back later), cheque and wallet. The owner switches each method on or off (venues.pay_methods;
--   null = cash, card and Benefit on, as every till had before; the rest off).
-- * A payment can carry a tip (kept apart from sales), a short note, and the code or account it used.
-- * Debts paid back at the till go into the open shift, so the X and Z reports count that money.

alter table till_payments drop constraint if exists till_payments_method_check;
alter table till_payments add constraint till_payments_method_check
  check (method in ('cash', 'card', 'benefit', 'talabat', 'keeta', 'voucher', 'gift', 'debt', 'cheque', 'wallet'));
alter table till_payments add column if not exists tip_fils integer not null default 0 check (tip_fils between 0 and 10000000);
alter table till_payments add column if not exists note text check (note is null or length(note) <= 120);
alter table till_payments add column if not exists ref_id uuid;

alter table tabs drop constraint if exists tabs_paid_method_check;
alter table tabs add constraint tabs_paid_method_check
  check (paid_method in ('cash', 'card', 'benefit', 'tap', 'mixed', 'talabat', 'keeta', 'voucher', 'gift', 'debt', 'cheque', 'wallet'));

alter table venues add column if not exists pay_methods jsonb;

-- A voucher or gift card: a code the guest shows, with what is left on it. Never deleted: switched off instead.
create table if not exists till_cards (
  id           uuid primary key default gen_random_uuid(),
  venue_id     uuid not null references venues(id) on delete cascade,
  kind         text not null check (kind in ('voucher', 'gift')),
  code         text not null check (code ~ '^[A-Z0-9]{4,16}$'),
  issued_fils  integer not null check (issued_fils between 1 and 10000000),
  balance_fils integer not null check (balance_fils between 0 and 10000000),
  note         text check (note is null or length(note) <= 120),
  active       boolean not null default true,
  created_by   uuid references staff_users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (venue_id, code)
);
alter table till_cards enable row level security;

-- A guest who pays later (house account / debt): what they owe now.
create table if not exists till_accounts (
  id           uuid primary key default gen_random_uuid(),
  venue_id     uuid not null references venues(id) on delete cascade,
  name         text not null check (length(name) between 2 and 80),
  phone        text check (phone is null or length(phone) <= 20),
  balance_fils integer not null default 0 check (balance_fils between 0 and 100000000),
  limit_fils   integer check (limit_fils is null or limit_fils between 0 and 100000000),
  note         text check (note is null or length(note) <= 120),
  active       boolean not null default true,
  created_by   uuid references staff_users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists till_accounts_venue_idx on till_accounts (venue_id, name);
alter table till_accounts enable row level security;

-- Money paid back on an account, in the shift it was taken in.
create table if not exists till_account_payments (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references venues(id) on delete cascade,
  account_id  uuid not null references till_accounts(id) on delete cascade,
  shift_id    uuid references shifts(id) on delete set null,
  method      text not null check (method in ('cash', 'card', 'benefit', 'cheque')),
  amount_fils integer not null check (amount_fils between 1 and 100000000),
  staff_id    uuid references staff_users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists till_account_payments_shift_idx on till_account_payments (shift_id);
create index if not exists till_account_payments_account_idx on till_account_payments (account_id, created_at desc);
alter table till_account_payments enable row level security;

-- Only the server (service role) reads or writes these, as with every till table.
drop policy if exists no_client_access on public.till_cards;
create policy no_client_access on public.till_cards as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists no_client_access on public.till_accounts;
create policy no_client_access on public.till_accounts as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists no_client_access on public.till_account_payments;
create policy no_client_access on public.till_account_payments as restrictive for all to anon, authenticated using (false) with check (false);
