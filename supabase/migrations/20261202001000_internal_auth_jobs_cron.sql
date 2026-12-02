-- Phase 3: internal auth (Vault), work-queue + digest helpers, nightly schedule.

-- 1) Vault entries. The internal secret is GENERATED here: its value is never printed,
--    committed or typed by anyone. pg_cron reads it from Vault; Edge Functions verify it via RPC.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'internal_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'internal_cron_secret',
      'Shared secret for pg_cron/pg_net -> Edge Function calls (x-internal-secret header)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'project_url') then
    perform vault.create_secret(
      'https://plrxsnpwngduclxmnblz.supabase.co',
      'project_url',
      'Supabase API URL used by pg_net to reach Edge Functions');
  end if;
end;
$$;

-- 2) Edge Functions call this (service role only) to check the x-internal-secret header.
create or replace function public.verify_internal_secret(candidate text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select ds.decrypted_secret = candidate
       from vault.decrypted_secrets ds
      where ds.name = 'internal_cron_secret'),
    false);
$$;
revoke all on function public.verify_internal_secret(text) from public, anon, authenticated;
grant execute on function public.verify_internal_secret(text) to service_role;

-- 3) Work queue: notes that need (re)embedding or (re)tagging. Edits bump content_updated_at.
create or replace function public.notes_needing_work(work text, max_rows int default 50)
returns table (note_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id
  from public.notes n
  where case work
          when 'embed' then n.embedded_at is null or n.content_updated_at > n.embedded_at
          when 'tag'   then n.tagged_at   is null or n.content_updated_at > n.tagged_at
          else false
        end
  order by n.created_at
  limit greatest(1, least(max_rows, 500));
$$;
revoke all on function public.notes_needing_work(text, int) from public, anon;
grant execute on function public.notes_needing_work(text, int) to authenticated, service_role;

-- 4) Daily digest (idempotent upsert keyed on owner/kind/period_start).
create or replace function public.upsert_daily_digest(p_day date, p_run jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from timestamptz := (p_day::timestamp)     at time zone 'Europe/Belgrade';
  v_to   timestamptz := ((p_day + 1)::timestamp) at time zone 'Europe/Belgrade';
  v_content jsonb;
  v_summary text;
  v_id uuid;
  v_prev jsonb;
begin
  with new_notes as (
    select n.id, n.title, coalesce(s.type, 'other') as type, c.name as client
    from public.notes n
    left join public.sources s on s.id = n.source_id
    left join public.clients c on c.id = n.client_id
    where n.created_at >= v_from and n.created_at < v_to
  ),
  open_items as (
    select count(*) as n
    from public.calls k, jsonb_array_elements(k.action_items) a
    where coalesce((a->>'done')::boolean, false) = false
  ),
  logs as (
    select
      coalesce(sum((l.details->>'redactions')::int) filter (where l.event = 'secret_redacted'), 0) as redactions,
      count(*) filter (where l.level = 'error') as errors
    from public.ingest_log l
    where l.created_at >= v_from and l.created_at < v_to
  )
  select jsonb_build_object(
    'day', p_day,
    'new_notes_count', (select count(*) from new_notes),
    'new_notes', coalesce((select jsonb_agg(jsonb_build_object('note_id', id, 'title', title, 'type', type, 'client', client))
                           from (select * from new_notes limit 50) x), '[]'::jsonb),
    'by_type', coalesce((select jsonb_object_agg(type, cnt) from (select type, count(*) cnt from new_notes group by type) t), '{}'::jsonb),
    'clients_touched', coalesce((select jsonb_agg(distinct client) from new_notes where client is not null), '[]'::jsonb),
    'open_action_items', (select n from open_items),
    'secrets_redacted', (select redactions from logs),
    'errors', (select errors from logs),
    'backlog', jsonb_build_object(
      'needs_embedding', (select count(*) from public.notes_needing_work('embed', 500)),
      'needs_tagging',   (select count(*) from public.notes_needing_work('tag', 500)))
  ) into v_content;

  select d.content->'runs' into v_prev
  from public.digests d where d.kind = 'daily' and d.period_start = p_day;

  v_content := v_content || jsonb_build_object(
    'runs', coalesce(v_prev, '[]'::jsonb) || jsonb_build_array(p_run || jsonb_build_object('at', now())));

  v_summary := format('%s new note(s)%s; %s client(s) touched; %s open action item(s); %s secret(s) redacted; %s error(s).',
    v_content->>'new_notes_count',
    case when (v_content->'by_type') <> '{}'::jsonb
         then ' (' || (select string_agg(key || ': ' || value, ', ') from jsonb_each_text(v_content->'by_type')) || ')'
         else '' end,
    jsonb_array_length(v_content->'clients_touched'),
    v_content->>'open_action_items',
    v_content->>'secrets_redacted',
    v_content->>'errors');

  insert into public.digests (kind, period_start, period_end, summary, content)
  values ('daily', p_day, p_day, v_summary, v_content)
  on conflict (owner_id, kind, period_start)
  do update set summary = excluded.summary, content = excluded.content
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.upsert_daily_digest(date, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_daily_digest(date, jsonb) to service_role;

-- 5) Calling Edge Functions from SQL (pg_net), authenticated with the Vault secret.
create or replace function private.invoke_edge_function(fn text, body jsonb default '{}'::jsonb, timeout_ms int default 300000)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_secret text;
  v_req bigint;
begin
  select decrypted_secret into v_base   from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'internal_cron_secret';
  if v_base is null or v_secret is null then
    raise exception 'Vault secrets project_url / internal_cron_secret are missing';
  end if;
  select net.http_post(
    url := v_base || '/functions/v1/' || fn,
    body := body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', v_secret),
    timeout_milliseconds := timeout_ms
  ) into v_req;
  return v_req;
end;
$$;
revoke all on function private.invoke_edge_function(text, jsonb, int) from public, anon, authenticated;

-- 6) Nightly job at 02:00 Europe/Belgrade. pg_cron runs in UTC and Belgrade has DST
--    (02:00 = 01:00 UTC in winter, 00:00 UTC in summer), so cron fires at both UTC hours
--    and the guard only lets the one that is 02:00 local through.
create or replace function private.run_nightly_update(force boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not force and extract(hour from (now() at time zone 'Europe/Belgrade')) <> 2 then
    return null;
  end if;
  return private.invoke_edge_function('nightly-update', jsonb_build_object('pass', 1, 'trigger', case when force then 'manual' else 'cron' end));
end;
$$;
revoke all on function private.run_nightly_update(boolean) from public, anon, authenticated;

select cron.schedule('second-brain-nightly-update', '0 0,1 * * *', $$select private.run_nightly_update();$$);
