-- 0066: HR files (Al Roshinah, 22 Dec 2026). One file per employee and one dated record list under it.
-- * hr_employees: who they are (ID number, CPR), where they work (department, position, who is in charge), how they were
--   hired (source, who interviewed), the contract and the monthly wage. staff_id links the person's till login when they have one.
-- * hr_records: everything dated about an employee: leave, warnings, wages paid, attendance (typed in now, the fingerprint
--   device later, see "source"), documents (the file sits in the private "hr" storage bucket), notes,
--   performance reviews (score 1 to 5), goals, training and the onboarding steps ticked off for a new starter.
-- * GCC paperwork on the file: passport, CPR, residence visa, LMRA work permit and health card with their expiry dates, IBAN,
--   an emergency contact, the planned daily shift and weekly day off, and the yearly leave entitlement (30 days by default).
-- * A leave request an employee sends from their own login waits as status 'pending' until HR approves or rejects it.
-- Personal data: the app's server reads these with the service key only. No browser key can read them (policies below),
-- and the "hr" bucket is private: a document opens through a short-lived signed link made for the signed-in owner.
-- Additive only. Safe to run twice. Run after 0065.

create table if not exists hr_employees (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references venues(id) on delete cascade,
  staff_id      uuid references staff_users(id) on delete set null,
  emp_no        integer not null,
  name          text not null check (length(name) between 1 and 80),
  cpr           text check (cpr is null or cpr ~ '^[0-9]{9}$'),
  nationality   text check (nationality is null or length(nationality) <= 40),
  phone         text check (phone is null or length(phone) <= 20),
  nickname      text check (nickname is null or length(nickname) <= 40),
  email         text check (email is null or length(email) <= 120),
  location      text check (location is null or length(location) <= 60),
  prior_months  integer check (prior_months is null or prior_months between 0 and 720),
  department    text not null default 'other' check (department in ('kitchen', 'waiter', 'reception', 'cashier', 'hr', 'it', 'supplies', 'drivers', 'cleaning', 'management', 'other')),
  position      text check (position is null or length(position) <= 60),
  in_charge     text check (in_charge is null or length(in_charge) <= 80),
  hire_source   text check (hire_source is null or length(hire_source) <= 80),
  interviewed_by text check (interviewed_by is null or length(interviewed_by) <= 80),
  hired_on      date,
  contract_type text check (contract_type is null or contract_type in ('permanent', 'full_time', 'part_time', 'temporary', 'trial')),
  contract_end  date,
  wage_fils     integer check (wage_fils is null or wage_fils between 0 and 100000000),
  status        text not null default 'active' check (status in ('active', 'on_leave', 'left')),
  left_on       date,
  gender        text check (gender is null or gender in ('male', 'female')),
  birth_date    date,
  passport_no   text check (passport_no is null or length(passport_no) <= 20),
  passport_expiry date,
  cpr_expiry    date,
  visa_expiry   date,
  permit_expiry date,
  health_expiry date,
  iban          text check (iban is null or length(iban) <= 34),
  emergency_name  text check (emergency_name is null or length(emergency_name) <= 80),
  emergency_phone text check (emergency_phone is null or length(emergency_phone) <= 20),
  allowance_fils integer check (allowance_fils is null or allowance_fils between 0 and 100000000),
  shift_start   text check (shift_start is null or shift_start ~ '^[0-2][0-9]:[0-5][0-9]$'),
  shift_end     text check (shift_end is null or shift_end ~ '^[0-2][0-9]:[0-5][0-9]$'),
  day_off       integer check (day_off is null or day_off between 0 and 6),
  leave_days    integer not null default 30 check (leave_days between 0 and 90),
  notes         text check (notes is null or length(notes) <= 2000),
  created_at    timestamptz not null default now(),
  unique (venue_id, emp_no)
);
create unique index if not exists hr_employees_cpr on hr_employees (venue_id, cpr) where cpr is not null;

create table if not exists hr_records (
  id          uuid primary key default gen_random_uuid(),
  venue_id    uuid not null references venues(id) on delete cascade,
  employee_id uuid not null references hr_employees(id) on delete cascade,
  kind        text not null check (kind in ('leave', 'warning', 'wage', 'attendance', 'document', 'note', 'review', 'goal', 'training', 'onboarding')),
  sub         text check (sub is null or length(sub) <= 40),
  day         date not null,
  day_to      date,
  time_in     text check (time_in is null or time_in ~ '^[0-2][0-9]:[0-5][0-9]$'),
  time_out    text check (time_out is null or time_out ~ '^[0-2][0-9]:[0-5][0-9]$'),
  amount_fils integer check (amount_fils is null or amount_fils between 0 and 100000000),
  score       integer check (score is null or score between 1 and 5),
  status      text not null default 'approved' check (status in ('approved', 'pending', 'rejected')),
  title       text check (title is null or length(title) <= 120),
  detail      text check (detail is null or length(detail) <= 2000),
  file_path   text,
  source      text not null default 'manual' check (source in ('manual', 'fingerprint', 'import')),
  created_by  uuid references staff_users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists hr_records_employee on hr_records (employee_id, kind, day desc);
create index if not exists hr_records_venue_day on hr_records (venue_id, kind, day desc);

-- The venue's fingerprint clock (ZKTeco, "Cloud Server Setting"). The clock cannot sign in, so it is known by its serial
-- number, which HR types in once. A punch only ever adds an attendance time to an employee file that already exists.
create table if not exists hr_devices (
  id           uuid primary key default gen_random_uuid(),
  venue_id     uuid not null references venues(id) on delete cascade,
  serial       text not null unique check (serial ~ '^[A-Za-z0-9]{6,32}$'),
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);
alter table hr_devices enable row level security;
drop policy if exists no_client_access on public.hr_devices;
create policy no_client_access on public.hr_devices as restrictive for all to anon, authenticated using (false) with check (false);

alter table hr_employees enable row level security;
alter table hr_records enable row level security;
drop policy if exists no_client_access on public.hr_employees;
create policy no_client_access on public.hr_employees as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists no_client_access on public.hr_records;
create policy no_client_access on public.hr_records as restrictive for all to anon, authenticated using (false) with check (false);

insert into storage.buckets (id, name, public, file_size_limit) values ('hr', 'hr', false, 4194304) on conflict (id) do nothing;
