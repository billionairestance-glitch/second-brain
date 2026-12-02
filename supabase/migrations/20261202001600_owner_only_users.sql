-- Only the Second Brain owner may use the Edge Functions with a user session.
-- (RLS already isolates rows per user, but functions such as ingest write with the service role
--  on the owner's behalf, and Claude-backed functions spend the owner's API credits.)
create or replace function public.is_brain_owner(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.owner_user_id = uid from private.app_settings s where s.id), false);
$$;
revoke all on function public.is_brain_owner(uuid) from public, anon, authenticated;
grant execute on function public.is_brain_owner(uuid) to service_role;
