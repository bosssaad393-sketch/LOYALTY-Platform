-- 0037: two small hardening steps from the database's own security check (2026-12-01).
--
-- * stamp_due: gets a fixed search_path, like every other function here, so it always reads this schema's objects.
-- * rls_auto_enable: on a Supabase project this function belongs to an event trigger that switches row level security
--   on for new tables. Nobody should call it through the public API, so the public roles lose EXECUTE. The trigger
--   itself keeps working. Skipped where the function does not exist (a plain Postgres, or a project without it).
-- Changes no data. Safe to run twice. Run after 0036.

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'stamp_due' and pg_get_function_identity_arguments(p.oid) = 'p_tiers jsonb, p_rewards_given integer') then
    alter function public.stamp_due(jsonb, integer) set search_path = public;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'rls_auto_enable' and p.pronargs = 0) then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
