-- 0055: money hardening from the 14 Dec 2026 audit (Al Roshinah replacing INVO).
--
-- * A void names the exact dish line it takes off (tab_adjustments.order_item_id), not just "a dish with this name and
--   price": two lines with the same name and price can no longer be mixed up, and a void whose round was cancelled
--   stops counting (the app checks that).
-- * Money rows are never deleted together with their bill or shift: a bill, shift or stock item that still has till
--   payments, voids/discounts, cash moves or stock moves cannot be deleted (it used to take them with it, silently).
--   NO ACTION, not RESTRICT, so deleting a whole venue (which removes both sides in one statement) still works.
-- * stock_move(): one Postgres function changes on_hand and writes the move in the same transaction, with the stock row
--   locked, so two tills at once can never leave the log and the shelf count apart. A served round is still taken off once.
-- * Every table that has row level security switched on but no policy gets one explicit "no client access" policy for
--   anon and authenticated. Nothing changes for the app (it uses the service role, which bypasses RLS); the intent is now
--   written down and Supabase's linter stops flagging 39 tables.
-- Additive only. Safe to run twice. Run after 0054, on the client's OWN database, after a backup.

-- 1. Voids name their dish line ----------------------------------------------------------------------------------------
alter table tab_adjustments add column if not exists order_item_id uuid references order_items(id) on delete set null;
create index if not exists tab_adjustments_item_idx on tab_adjustments (order_item_id) where order_item_id is not null;

-- 2. No silent cascade on money ---------------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tbl, a.attname as col, c.confrelid::regclass as ref
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
      and (
        (c.conrelid = to_regclass('public.tab_adjustments') and a.attname = 'tab_id') or
        (c.conrelid = to_regclass('public.till_payments')   and a.attname = 'tab_id') or
        (c.conrelid = to_regclass('public.cash_moves')      and a.attname = 'shift_id') or
        (c.conrelid = to_regclass('public.stock_moves')     and a.attname = 'stock_id')
      )
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references %s(id)', r.tbl, r.conname, r.col, r.ref);
  end loop;
end $$;

-- 3. Stock moves and on_hand in one step ------------------------------------------------------------------------------
-- Answers the new amount on hand, or null when the item is not this venue's. kind: receive / waste (p_qty > 0),
-- count (p_qty = what was counted), sale (p_qty > 0, needs p_order; a second call for the same round changes nothing).
create or replace function stock_move(p_venue uuid, p_stock uuid, p_kind text, p_qty numeric, p_order uuid, p_note text, p_staff uuid)
returns numeric
language plpgsql security definer set search_path = public as $$
declare
  cur numeric;
  d   numeric;
  n   int;
begin
  if p_qty is null or p_qty < 0 or p_qty > 1000000 then raise exception 'stock quantity out of range'; end if;
  select on_hand into cur from stock_items where id = p_stock and venue_id = p_venue for update;
  if not found then return null; end if;
  d := case p_kind
         when 'receive' then round(p_qty, 3)
         when 'waste'   then -round(p_qty, 3)
         when 'count'   then round(p_qty - cur, 3)
         when 'sale'    then -round(p_qty, 3)
       end;
  if d is null then raise exception 'unknown stock move kind'; end if;
  if p_kind = 'sale' then
    if p_order is null then raise exception 'a sale needs its round'; end if;
    insert into stock_moves (venue_id, stock_id, kind, delta, order_id, staff_id)
    values (p_venue, p_stock, 'sale', d, p_order, p_staff)
    on conflict (order_id, stock_id) where kind = 'sale' do nothing;
    get diagnostics n = row_count;
    if n = 0 then return cur; end if; -- this round was already taken off this item
  else
    insert into stock_moves (venue_id, stock_id, kind, delta, note, staff_id)
    values (p_venue, p_stock, p_kind, d, nullif(left(coalesce(p_note, ''), 120), ''), p_staff);
  end if;
  update stock_items set on_hand = round(cur + d, 3) where id = p_stock and venue_id = p_venue;
  return round(cur + d, 3);
end $$;

revoke all on function stock_move(uuid, uuid, text, numeric, uuid, text, uuid) from public, anon, authenticated;
grant execute on function stock_move(uuid, uuid, text, numeric, uuid, text, uuid) to service_role;

-- 4. RLS: say "no client access" out loud ------------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
  loop
    execute format('create policy no_client_access on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', t.relname);
  end loop;
end $$;
