-- Upcoming calls + "only my notes" (2026-12-04)
-- scheduled_calls: calls you plan (entered by hand; nothing pushes future meetings in yet).
-- When a recorded call arrives for the same client within ±3 hours of starts_at (sources.occurred_at),
-- the scheduled call is marked done and linked to it (trigger on calls, so any ingest path is covered).
-- is_owner_attendee(): used by ingest to skip Fathom meetings you weren't in.

create table public.scheduled_calls (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (btrim(title) <> ''),
  client_id    uuid references public.clients(id) on delete set null,
  starts_at    timestamptz not null,
  duration_min integer not null default 30 check (duration_min between 5 and 600),
  meeting_url  text check (meeting_url is null or meeting_url ~* '^https?://'),
  agenda       text,
  status       text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  call_id      uuid references public.calls(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.scheduled_calls is 'Upcoming calls. Auto-linked (status=done) when the recording arrives.';
create index scheduled_calls_owner_id_idx on public.scheduled_calls (owner_id);
create index scheduled_calls_client_id_idx on public.scheduled_calls (client_id);
create index scheduled_calls_call_id_idx on public.scheduled_calls (call_id);
create index scheduled_calls_starts_at_idx on public.scheduled_calls (starts_at) where status = 'scheduled';

create trigger set_owner_id before insert on public.scheduled_calls
  for each row execute function private.set_owner_id();
create trigger set_updated_at before update on public.scheduled_calls
  for each row execute function private.set_updated_at();
alter table public.scheduled_calls enable row level security;
revoke all on table public.scheduled_calls from anon;
create policy scheduled_calls_owner_all on public.scheduled_calls for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy scheduled_calls_service_role_all on public.scheduled_calls for all to service_role
  using (true) with check (true);

create or replace function private.link_scheduled_call()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if new.client_id is null then return new; end if;
  select s.occurred_at into v_at from public.sources s where s.id = new.source_id;
  if v_at is null then return new; end if;
  update public.scheduled_calls sc
     set status = 'done', call_id = new.id
   where sc.id = (
     select x.id from public.scheduled_calls x
      where x.owner_id = new.owner_id and x.client_id = new.client_id
        and x.status = 'scheduled' and x.call_id is null
        and x.starts_at between v_at - interval '3 hours' and v_at + interval '3 hours'
      order by abs(extract(epoch from x.starts_at - v_at))
      limit 1);
  return new;
end;
$$;
revoke all on function private.link_scheduled_call() from public, anon, authenticated;

create trigger link_scheduled_call after insert or update of client_id on public.calls
  for each row execute function private.link_scheduled_call();

-- true when any attendee is me: role 'internal' (Fathom: same company as the recorder), the owner's
-- auth email, or a name in owner_aliases. No attendees listed -> true (can't tell, so keep the note).
create or replace function public.is_owner_attendee(p_attendees jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_array_length(coalesce(p_attendees, '[]'::jsonb)) = 0
      or exists (
        select 1
          from jsonb_array_elements(p_attendees) a
         where lower(coalesce(a->>'role', '')) = 'internal'
            or lower(btrim(a->>'email')) = (
                 select lower(u.email) from auth.users u
                  where u.id = (select s.owner_user_id from private.app_settings s where s.id))
            or exists (select 1 from public.owner_aliases o where lower(btrim(o.alias)) = lower(btrim(a->>'name'))));
$$;
revoke all on function public.is_owner_attendee(jsonb) from public, anon, authenticated;
grant execute on function public.is_owner_attendee(jsonb) to service_role;
