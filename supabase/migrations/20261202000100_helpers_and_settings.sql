-- Phase 1.1: private helper schema, single-owner settings, shared trigger functions

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Single-row settings table: who owns rows written by Edge Functions / cron (service role has no auth.uid()).
create table private.app_settings (
  id            boolean primary key default true check (id),
  owner_user_id uuid references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now()
);
insert into private.app_settings (id) values (true) on conflict do nothing;

-- updated_at maintenance
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- owner_id resolution: the logged-in user, else the configured owner (for service-role writers).
create or replace function private.set_owner_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.owner_id is null then
    new.owner_id := coalesce(
      auth.uid(),
      (select s.owner_user_id from private.app_settings s where s.id)
    );
  end if;
  if new.owner_id is null then
    raise exception 'owner_id could not be resolved: sign in, or set private.app_settings.owner_user_id';
  end if;
  return new;
end;
$$;
revoke all on function private.set_owner_id() from public, anon, authenticated;
