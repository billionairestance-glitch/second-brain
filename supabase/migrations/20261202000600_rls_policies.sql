-- Phase 1.6: RLS on every table.
--   authenticated: only rows where owner_id = auth.uid()
--   service_role : full access (Edge Functions, cron). service_role also has BYPASSRLS; the
--                  explicit policy documents intent and survives if that ever changes.
--   anon         : no table privileges at all.

do $$
declare
  t text;
begin
  foreach t in array array[
    'clients','offers','frameworks','framework_offers','client_frameworks',
    'sources','notes','chunks','calls','tags','note_tags','ingest_log','digests'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);

    execute format($p$
      create policy %I on public.%I
        for all to authenticated
        using ((select auth.uid()) = owner_id)
        with check ((select auth.uid()) = owner_id)
    $p$, t || '_owner_all', t);

    execute format($p$
      create policy %I on public.%I
        for all to service_role
        using (true)
        with check (true)
    $p$, t || '_service_role_all', t);
  end loop;
end;
$$;

-- private.app_settings: only service_role / postgres may touch it.
alter table private.app_settings enable row level security;
