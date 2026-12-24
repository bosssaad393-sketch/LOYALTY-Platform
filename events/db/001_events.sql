-- Orbyn Events (Saad, 23 Dec 2026): a pop-up stall with one item, a number per order, a tracking page and a dashboard.
-- Everything lives in its own schema, "events". The only door is the ev_* functions, and only the server's own role
-- may call them (../api on Vercel). It runs on any Postgres, and running it again changes nothing. Removing it all: drop schema events cascade, and the ev_* functions.

create schema if not exists events;
revoke all on schema events from public;

create table if not exists events.settings (
  id int primary key default 1 check (id = 1),
  event_name text not null default 'Al Roshinah',
  items jsonb not null default '[{"id":"tikka-taco","en":"Tikka Taco","ar":"تيكا تاكو","price":2000,"options":[{"id":"spicy","en":"Spicy","ar":"حار"},{"id":"not-spicy","en":"Not Spicy","ar":"غير حار"}]}]',
  -- VAT is printed only when a VAT number is set: a seller without one may not show VAT.
  vat_number text,
  vat_bp int not null default 1000 check (vat_bp between 0 and 5000),
  receipt_header text,
  receipt_footer text,
  owner_pin text,
  setup_code text,
  phone_orders boolean not null default true,
  push_public text,
  push_private text
);
insert into events.settings (id) values (1) on conflict do nothing;
-- The company's details as its own bill and its own website show them (24 Dec 2026). The tax law asks for the address. From the moment the dashboard has its PIN, only the dashboard changes them.
update events.settings set vat_number = '220005953300002', receipt_header = E'Al Roshinah Restaurant & Cafe\nBuilding 1376W, Road 4541\nBlock 745, Sanad, Bahrain\nCR No. 38264-09\n+973 77909080\nalroshinah.com' where owner_pin is null;

-- Who sells: everybody has their own PIN on the Sunmi, and every sale carries the seller's name.
create table if not exists events.people (name text primary key check (length(name) between 1 and 40), pin text not null);

create table if not exists events.devices (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('owner', 'staff')),
  token_hash text not null unique,
  letter text not null default '',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  removed boolean not null default false
);

create table if not exists events.orders (
  id uuid primary key,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{16}$'),
  device_id uuid references events.devices(id),
  day date not null,
  letter text not null check (letter ~ '^[A-Z]{0,2}$'),
  n int not null check (n between 1 and 99999),
  lines jsonb not null,
  qty int not null check (qty between 1 and 200),
  total_fils int not null check (total_fils between 0 and 10000000),
  method text check (method in ('cash', 'card', 'benefit')),
  -- 'new' = ordered on the customer's own phone and not paid yet; 'dropped' = never paid. Neither is ever a sale.
  status text not null default 'making' check (status in ('new', 'dropped', 'making', 'ready', 'done', 'cancelled')),
  status_at timestamptz not null,
  created_at timestamptz not null,
  received_at timestamptz not null default now(),
  ready_at timestamptz,
  ip text, -- fingerprint of the address a phone order came from, only while it waits to be paid
  constraint paid_or_not check ((method is null) = (status in ('new', 'dropped')))
);
alter table events.orders add column if not exists ip text;
alter table events.orders add column if not exists seller text not null default '';
alter table events.orders add column if not exists note text; -- the number of the credit note the Sunmi printed when the money went back
alter table events.devices add column if not exists name text not null default ''; -- who is selling on it now
create index if not exists orders_day on events.orders (day);
create index if not exists orders_active on events.orders (created_at) where status in ('new', 'making', 'ready');

create table if not exists events.alerts (
  order_id uuid not null references events.orders(id) on delete cascade,
  endpoint text not null,
  primary key (order_id, endpoint)
);

create table if not exists events.tries (ip text not null, role text not null, at timestamptz not null default now());

alter table events.settings enable row level security;
alter table events.people enable row level security;
alter table events.devices enable row level security;
alter table events.orders enable row level security;
alter table events.alerts enable row level security;
alter table events.tries enable row level security;

-- The event's day turns over at 5 in the morning in Bahrain, so a late night keeps one run of numbers.
create or replace function events.day_of(t timestamptz) returns date language sql immutable
as $$ select ((t at time zone 'UTC') + interval '3 hours' - interval '5 hours')::date $$;

create or replace function events.public_settings() returns jsonb language sql stable
as $$ select jsonb_build_object('event', event_name, 'items', items, 'vatNumber', vat_number, 'vatBp', vat_bp, 'header', receipt_header, 'footer', receipt_footer, 'phone', phone_orders) from events.settings where id = 1 $$;

create or replace function events.device(p_token text, p_role text) returns events.devices language plpgsql
as $$
declare d events.devices;
begin
  update events.devices set last_seen_at = now() where token_hash = p_token and role = p_role and not removed returning * into d;
  if d.id is null then raise exception 'signed_out'; end if;
  return d;
end $$;

-- ---- signing in ----------------------------------------------------------------------------------------------------

drop function if exists public.ev_session(text, text, text), public.ev_setup(text, text, text, text), public.ev_pin(text, text, text), public.ev_try(text, text); -- the first version, with one PIN for every Sunmi

/* One sign-in attempt: counted BEFORE the PIN is looked at. 5 in 15 minutes for one address. For everybody together 40: in
   15 minutes for the dashboard, in a day for the Sunmi, whose PINs may be only 4 numbers long.
   Each PIN has its own count: somebody who knows the Sunmi PIN must not get more guesses at the dashboard PIN. So has a
   Sunmi that is signed in (p_was) and only changes the person: a stranger's wrong tries must not stop that. */
create or replace function public.ev_try(p_ip text, p_role text, p_was text default null) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
declare s events.settings; mine int; everyone int;
begin
  perform pg_advisory_xact_lock(815002);
  delete from events.tries where at < now() - interval '1 day';
  if p_role = 'staff' and exists (select 1 from events.devices where token_hash = p_was and role = 'staff' and not removed) then p_role := 'change'; end if;
  select count(*) filter (where ip = p_ip and at > now() - interval '15 minutes'), count(*) filter (where p_role in ('staff', 'change') or at > now() - interval '15 minutes') into mine, everyone from events.tries where role = p_role;
  if mine >= 5 or everyone >= 40 then return jsonb_build_object('blocked', true); end if;
  insert into events.tries (ip, role) values (p_ip, p_role);
  select * into s from events.settings where id = 1;
  return jsonb_build_object('blocked', false, 'owner', s.owner_pin, 'people', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'pin', pin) order by name), '[]') from events.people));
end $$;

/* The PIN was right. A Sunmi gets the first free letter (the first has none: 1, 2, 3; the next B1, B2) and the number to go on from.
   p_was = the Sunmi's sign-in until now: when it still counts, only the person changes and it stays the same Sunmi ('same'). */
create or replace function public.ev_session(p_role text, p_token text, p_ip text, p_name text, p_was text) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
declare l text := ''; d events.devices; nxt int; t text;
begin
  if p_role = 'staff' then
    update events.devices set name = p_name, last_seen_at = now() where token_hash = p_was and role = 'staff' and not removed returning * into d;
  end if;
  -- Only this try is taken back. The wrong ones before it stop counting for this address, but not for the day: whoever knows
  -- one PIN could otherwise guess the others for ever.
  t := case when d.id is null then p_role else 'change' end;
  delete from events.tries where ctid = (select ctid from events.tries where ip = p_ip and role = t order by at desc limit 1);
  update events.tries set at = at - interval '15 minutes' where ip = p_ip and role = t and at > now() - interval '15 minutes';
  if p_role = 'staff' and d.id is null then
    perform pg_advisory_xact_lock(815001);
    -- Q is kept for the orders customers make on their own phones. A letter used in the last 20 hours is not given again:
    -- a Sunmi that was signed out may still hold numbers it has not sent.
    select x into l from (select i, case when i = 1 then '' when i <= 26 then chr(64 + i) else chr(64 + (i - 1) / 26) || chr(65 + (i - 1) % 26) end x from generate_series(1, 600) i) q
      where x <> 'Q' and not exists (select 1 from events.devices where role = 'staff' and letter = q.x and (not removed or last_seen_at > now() - interval '20 hours')) order by i limit 1;
  end if;
  if d.id is null then insert into events.devices (role, token_hash, letter, name) values (p_role, p_token, coalesce(l, 'ZZ'), coalesce(p_name, '')) returning * into d; end if;
  select coalesce(max(n), 0) into nxt from events.orders where day = events.day_of(now()) and letter = d.letter;
  return jsonb_build_object('letter', d.letter, 'day', events.day_of(now()), 'last', nxt, 'name', d.name, 'same', d.token_hash <> p_token);
end $$;

/* The first dashboard PIN, once, with the one-time code. */
create or replace function public.ev_setup(p_code text, p_owner text, p_ip text) returns boolean language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  update events.settings set owner_pin = p_owner, setup_code = null where id = 1 and setup_code is not null and setup_code = p_code;
  if not found then return false; end if;
  delete from events.tries where ip = p_ip and role = 'setup';
  return true;
end $$;

-- ---- the Sunmi -----------------------------------------------------------------------------------------------------

/*
 * The Sunmi hands over the orders it has not had an answer for and gets back what is still open on every Sunmi.
 * An order is made on the device (its id, number and link), so sending it twice changes nothing. The newest status wins,
 * except that a cancelled order stays cancelled: the money went back.
 */
create or replace function public.ev_sync(p_token text, p_orders jsonb) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
declare d events.devices; o jsonb; old events.orders; at_ timestamptz; made timestamptz; sold_by text; saved jsonb := '[]'; refused jsonb := '[]'; ready uuid[] := '{}'; st text;
begin
  d := events.device(p_token, 'staff');
  for o in select * from jsonb_array_elements(coalesce(p_orders, '[]')) loop
    begin
      st := o->>'status';
      at_ := least((o->>'statusAt')::timestamptz, now());
      made := least((o->>'at')::timestamptz, now());
      sold_by := left(coalesce(nullif(o->>'seller', ''), d.name), 40); -- sold before anybody signed in: whoever signs in and sends it
      select * into old from events.orders where id = (o->>'id')::uuid for update;
      if not found then
        if st in ('new', 'dropped') then raise exception 'unpaid'; end if;
        if (select sum((l->>'qty')::int * (l->>'price')::int) from jsonb_array_elements(o->'lines') l) is distinct from (o->>'total')::int then raise exception 'total'; end if;
        if exists (select 1 from jsonb_array_elements(o->'lines') l where (l->>'qty')::int < 1 or (l->>'price')::int < 0) then raise exception 'line'; end if;
        insert into events.orders (id, token, device_id, seller, day, letter, n, lines, qty, total_fils, method, status, status_at, created_at, ready_at)
        values ((o->>'id')::uuid, o->>'token', d.id, sold_by, (o->>'day')::date, o->>'letter', (o->>'n')::int, o->'lines',
          (select sum((l->>'qty')::int) from jsonb_array_elements(o->'lines') l), (o->>'total')::int, o->>'method', st, at_, made,
          case when st = 'ready' then at_ end); -- sent only once it was collected: when it was ready is not known, so the average wait leaves it out
        if st = 'ready' then ready := ready || (o->>'id')::uuid; end if;
      elsif old.status in ('new', 'dropped') then
        -- An order from a customer's phone: paid at this Sunmi, or taken off the list. Paid always wins, and its wait starts now.
        if st = 'dropped' then
          update events.orders set status = st, status_at = at_, ip = null where id = old.id;
        elsif st <> 'new' then
          update events.orders set status = st, status_at = at_, method = o->>'method', created_at = made, device_id = d.id, seller = sold_by, ip = null, ready_at = case when st = 'ready' then at_ end where id = old.id;
          if st = 'ready' then ready := ready || old.id; end if;
        end if;
      elsif old.letter = 'Q' and old.device_id is distinct from d.id and st not in ('new', 'dropped') and made <> old.created_at then
        -- Paid here as well, while another Sunmi had already taken the money: that Sunmi must be told, not thanked.
        raise exception 'paid_twice';
      elsif st not in ('new', 'dropped') and old.status <> 'cancelled' and old.status <> st and (st = 'cancelled' or at_ >= old.status_at) then
        update events.orders set status = st, status_at = greatest(at_, old.status_at), ready_at = case when st = 'making' then null else coalesce(ready_at, case when st = 'ready' then at_ end) end where id = old.id;
        if st = 'ready' then ready := ready || old.id; end if;
      end if;
      if st = 'cancelled' and o->>'note' ~ '^CN-[A-Z]{0,2}[0-9]{1,6}$' then update events.orders set note = coalesce(note, o->>'note') where id = (o->>'id')::uuid and status = 'cancelled'; end if;
      saved := saved || jsonb_build_array(o->>'id');
    exception when others then
      -- One order the database cannot take must not hold up the rest; the Sunmi keeps it and shows it.
      refused := refused || jsonb_build_array(o->>'id');
    end;
  end loop;
  return jsonb_build_object(
    'now', now(), 'saved', saved, 'refused', refused, 'letter', d.letter, 'settings', events.public_settings(), 'day', events.day_of(now()),
    'last', (select coalesce(max(n), 0) from events.orders where day = events.day_of(now()) and letter = d.letter),
    'notes', (select coalesce(max(substr(note, 4 + length(d.letter))::int), 0) from events.orders where note ~ ('^CN-' || d.letter || '[0-9]+$')), -- this Sunmi's last credit note
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'token', token, 'day', day, 'letter', letter, 'n', n, 'lines', lines, 'total', total_fils, 'method', method, 'seller', seller, 'note', note, 'status', status, 'statusAt', status_at, 'at', created_at) order by created_at), '[]')
      from events.orders where (status in ('making', 'ready') and created_at > now() - interval '20 hours') or (status in ('done', 'cancelled') and status_at > now() - interval '30 minutes') or (status = 'new' and created_at > now() - interval '2 hours')),
    'alert', (select coalesce(jsonb_agg(endpoint), '[]') from events.alerts where order_id = any(ready)));
end $$;

-- ---- the guest -----------------------------------------------------------------------------------------------------

/* What the customer's page shows before they order. */
create or replace function public.ev_menu() returns jsonb language sql stable security definer set search_path = events, pg_temp
as $$ select jsonb_build_object('event', event_name, 'items', items, 'phone', phone_orders) from events.settings where id = 1 $$;

/*
 * An order from the customer's own phone, to be paid at the stall. Names and prices come from the settings, never from the
 * phone. The phone makes the id and the link, so sending it twice stays one order. 30 from one address in half
 * an hour may wait to be paid (many phones share one address on a mobile network) and 150 from everybody, so one address
 * can never use up everybody's places. Paying frees the place.
 */
create or replace function public.ev_order(p_id uuid, p_order text, p_lines jsonb, p_ip text) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
declare old events.orders; s events.settings; ls jsonb := '[]'; l jsonb; i jsonb; o jsonb; q int; total int := 0; many int := 0; nxt int;
begin
  perform pg_advisory_xact_lock(815003);
  select * into old from events.orders where id = p_id;
  if found then return case when old.token = p_order then jsonb_build_object('number', old.letter || old.n) else jsonb_build_object('error', 'order') end; end if;
  select * into s from events.settings where id = 1;
  if not s.phone_orders then return jsonb_build_object('error', 'closed'); end if;
  update events.orders set ip = null where ip is not null and created_at < now() - interval '2 hours';
  if (select count(*) from events.orders where status = 'new' and ip = p_ip and created_at > now() - interval '30 minutes') >= 30
    or (select count(*) from events.orders where status = 'new' and created_at > now() - interval '2 hours') >= 150 then return jsonb_build_object('error', 'busy'); end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    q := (l->>'qty')::int; i := null; o := null;
    select x into i from jsonb_array_elements(s.items) x where x->>'id' = l->>'id';
    select x into o from jsonb_array_elements(i->'options') x where x->>'id' = l->>'opt';
    if i is null or q is null or q < 1 or (o is null and jsonb_array_length(i->'options') > 0) then return jsonb_build_object('error', 'order'); end if;
    ls := ls || jsonb_build_array(jsonb_build_object('id', i->>'id', 'name', i->>'en', 'qty', q, 'price', (i->>'price')::int) || case when o is null then '{}' else jsonb_build_object('opt', o->>'id', 'optName', o->>'en') end);
    many := many + q; total := total + q * (i->>'price')::int;
  end loop;
  if many < 1 or many > 20 then return jsonb_build_object('error', 'order'); end if;
  select coalesce(max(n), 0) + 1 into nxt from events.orders where day = events.day_of(now()) and letter = 'Q';
  insert into events.orders (id, token, day, letter, n, lines, qty, total_fils, status, status_at, created_at, ip)
  values (p_id, p_order, events.day_of(now()), 'Q', nxt, ls, many, total, 'new', now(), now(), p_ip);
  return jsonb_build_object('number', 'Q' || nxt);
end $$;

create or replace function public.ev_track(p_order text) returns jsonb language sql stable security definer set search_path = events, pg_temp
as $$
  select jsonb_build_object('number', o.letter || o.n, 'status', case when o.status = 'new' and o.created_at < now() - interval '2 hours' then 'dropped' else o.status end, 'at', o.created_at, 'lines', o.lines, 'total', o.total_fils,
    'ahead', (select count(*) from events.orders x where x.status = 'making' and x.created_at < o.created_at and x.created_at > now() - interval '20 hours'))
  from events.orders o where o.token = p_order and o.created_at > now() - interval '2 days'
$$;

/* The customer types the number on the receipt and gets the link to that order's page: today's orders only. Anybody may
   look up any number; the page behind it says how the order is going and what was ordered, never who ordered it. */
create or replace function public.ev_find(p_number text) returns text language sql stable security definer set search_path = events, pg_temp
as $$ select token from events.orders where day = events.day_of(now()) and letter || n = p_number and status <> 'dropped' order by created_at desc limit 1 $$;

create or replace function public.ev_alert(p_order text, p_endpoint text) returns boolean language plpgsql security definer set search_path = events, pg_temp
as $$
declare k uuid;
begin
  select id into k from events.orders where token = p_order and status in ('making', 'ready') for update;
  if k is null then return false; end if;
  if (select count(*) from events.alerts where order_id = k) < 5 then insert into events.alerts (order_id, endpoint) values (k, p_endpoint) on conflict do nothing; end if;
  return true;
end $$;

create or replace function public.ev_forget(p_endpoint text) returns void language sql security definer set search_path = events, pg_temp
as $$ delete from events.alerts where endpoint = p_endpoint $$;

/* The key pair alerts are signed with: made by the server the first time, then always the same one. */
create or replace function public.ev_push_keys(p_public text, p_private text) returns jsonb language sql security definer set search_path = events, pg_temp
as $$
  update events.settings set push_public = coalesce(push_public, p_public), push_private = coalesce(push_private, p_private) where id = 1
  returning jsonb_build_object('publicKey', push_public, 'privateKey', push_private)
$$;

-- ---- the dashboard -------------------------------------------------------------------------------------------------

/* One day's figures, or every day's when p_day is null. Cancelled orders are counted on their own, never as sales. */
create or replace function public.ev_report(p_token text, p_day date, p_all_orders boolean) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
declare r jsonb;
begin
  perform events.device(p_token, 'owner');
  with o as (select * from events.orders where method is not null and (p_day is null or day = p_day)), s as (select * from o where status <> 'cancelled'),
  l as (select x->>'id' item, x->>'opt' opt, max(x->>'name') as name, max(x->>'optName') as opt_name, sum((x->>'qty')::int) qty, sum((x->>'qty')::int * (x->>'price')::int) fils from s, jsonb_array_elements(s.lines) x group by 1, 2)
  select jsonb_build_object(
    'today', events.day_of(now()),
    'days', (select coalesce(jsonb_agg(day order by day desc), '[]') from (select distinct day from events.orders where method is not null) q),
    'now', now(), 'open', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', letter || n, 'at', created_at, 'lines', lines, 'total', total_fils, 'method', method, 'status', status, 'readyAt', ready_at) order by created_at), '[]') from events.orders where day = events.day_of(now()) and status in ('making', 'ready')),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'orders', c, 'fils', f) order by day), '[]') from (select day, count(*) c, sum(total_fils) f from events.orders where method is not null and status <> 'cancelled' and day > events.day_of(now()) - 14 group by day) q),
    'sales', (select coalesce(sum(total_fils), 0) from s), 'orders', (select count(*) from s), 'items', (select coalesce(sum(qty), 0) from s),
    'cancelled', (select count(*) from o where status = 'cancelled'), 'cancelledFils', (select coalesce(sum(total_fils), 0) from o where status = 'cancelled'),
    'making', (select count(*) from s where status = 'making'), 'ready', (select count(*) from s where status = 'ready'),
    'waitSeconds', (select round(avg(extract(epoch from ready_at - created_at))) from s where ready_at is not null),
    'sauces', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'opt', opt, 'optName', opt_name, 'qty', qty, 'fils', fils) order by qty desc), '[]') from l),
    'methods', (select coalesce(jsonb_object_agg(method, jsonb_build_object('orders', c, 'fils', f)), '{}') from (select method, count(*) c, sum(total_fils) f from s group by 1) q),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'orders', c, 'fils', f) order by h0), '[]') from (select extract(hour from (created_at at time zone 'UTC') + interval '3 hours')::int h, (extract(hour from (created_at at time zone 'UTC') + interval '3 hours')::int + 19) % 24 h0, count(*) c, sum(total_fils) f from s group by 1, 2) q),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', letter || n, 'day', day, 'at', created_at, 'lines', lines, 'total', total_fils, 'method', method, 'status', status, 'seller', seller, 'note', note, 'readyAt', ready_at) order by created_at desc), '[]')
      from (select * from o order by created_at desc limit case when p_all_orders then 20000 else 40 end) q),
    'sellers', (select coalesce(jsonb_agg(jsonb_build_object('name', seller, 'orders', c, 'fils', f) order by f desc, seller), '[]') from (select seller, count(*) c, sum(total_fils) f from s group by 1) q),
    'settings', events.public_settings(),
    'people', (select coalesce(jsonb_agg(name order by name), '[]') from events.people),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'letter', letter, 'name', name, 'seen', last_seen_at) order by letter), '[]') from events.devices where role = 'staff' and not removed)
  ) into r;
  return r;
end $$;

create or replace function public.ev_cancel(p_token text, p_id uuid) returns boolean language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  update events.orders set status = 'cancelled', status_at = now() where id = p_id and method is not null and status <> 'cancelled';
  return found;
end $$;

/* p_was = the settings the form was filled from. Null back = somebody else changed them since; nothing is saved. The same save sent twice is fine. */
create or replace function public.ev_save(p_token text, p_was jsonb, p jsonb) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  update events.settings set event_name = p->>'event', items = p->'items', vat_number = nullif(p->>'vatNumber', ''), receipt_header = nullif(p->>'header', ''), receipt_footer = nullif(p->>'footer', ''), phone_orders = (p->>'phone')::boolean where id = 1 and (events.public_settings() = p_was
    or (event_name, items, coalesce(vat_number, ''), coalesce(receipt_header, ''), coalesce(receipt_footer, ''), phone_orders) = (p->>'event', p->'items', p->>'vatNumber', p->>'header', p->>'footer', (p->>'phone')::boolean));
  if not found then return null; end if;
  return events.public_settings();
end $$;

/* Every PIN there is, for the server to see that a new one is not taken. */
create or replace function public.ev_pins(p_token text) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  return jsonb_build_object('owner', (select owner_pin from events.settings where id = 1), 'people', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'pin', pin)), '[]') from events.people));
end $$;

/* A PIN for somebody new, a new PIN for a name that is there, or none any more (p_pin null). A Sunmi that person is signed in on asks for a PIN again. */
create or replace function public.ev_person(p_token text, p_name text, p_pin text) returns jsonb language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  if p_pin is null then delete from events.people where name = p_name;
  else insert into events.people (name, pin) values (p_name, p_pin) on conflict (name) do update set pin = excluded.pin; end if;
  update events.devices set removed = true where role = 'staff' and name = p_name;
  delete from events.tries where role in ('staff', 'change'); -- a stranger's wrong PINs close the sign-in for everybody: this is how the owner opens it again
  return (select coalesce(jsonb_agg(name order by name), '[]') from events.people);
end $$;

/* A new dashboard PIN signs out every other dashboard. */
create or replace function public.ev_pin(p_token text, p_pin text) returns boolean language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  update events.settings set owner_pin = p_pin where id = 1;
  update events.devices set removed = true where role = 'owner' and token_hash <> p_token;
  return true;
end $$;

create or replace function public.ev_remove(p_token text, p_id uuid) returns boolean language plpgsql security definer set search_path = events, pg_temp
as $$
begin
  perform events.device(p_token, 'owner');
  update events.devices set removed = true where id = p_id and role = 'staff';
  return found;
end $$;

-- Nobody but the server's own role may call any of it.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ev\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
