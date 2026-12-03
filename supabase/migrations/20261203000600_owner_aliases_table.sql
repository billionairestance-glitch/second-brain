-- Follow-up to 20261203000500 (security advisor 0029): action_owner_scope was SECURITY DEFINER (to read
-- private.app_settings) and callable through the API. Aliases now live in an owner-only table with the same
-- RLS as every other table, so the function can be SECURITY INVOKER.
-- Edit aliases in the Table Editor: public.owner_aliases (lower-case not required; matching ignores case).

create table if not exists public.owner_aliases (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  alias      text not null check (btrim(alias) <> ''),
  created_at timestamptz not null default now()
);
create unique index if not exists owner_aliases_owner_alias_key on public.owner_aliases (owner_id, lower(alias));
comment on table public.owner_aliases is 'Names that mean "me" as an action-item owner (mine vs others in v_open_action_items and digests).';

create trigger set_owner_id before insert on public.owner_aliases
  for each row execute function private.set_owner_id();

alter table public.owner_aliases enable row level security;
revoke all on table public.owner_aliases from anon;
create policy owner_aliases_owner_all on public.owner_aliases
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy owner_aliases_service_role_all on public.owner_aliases
  for all to service_role using (true) with check (true);

insert into public.owner_aliases (alias)
select unnest(s.owner_aliases) from private.app_settings s where s.id
on conflict do nothing;

alter table private.app_settings drop column if exists owner_aliases;

create or replace function public.action_owner_scope(p_owner text, p_attendees jsonb default '[]'::jsonb)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when nullif(btrim(p_owner), '') is null then 'mine'
    when exists (select 1 from public.owner_aliases o where lower(btrim(o.alias)) = lower(btrim(p_owner)))
      then 'mine'
    when exists (select 1 from jsonb_array_elements(coalesce(p_attendees, '[]'::jsonb)) a
                  where lower(a->>'role') = 'internal' and lower(btrim(a->>'name')) = lower(btrim(p_owner)))
      then 'mine'
    else 'others'
  end;
$$;
