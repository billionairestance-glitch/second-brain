-- Open-to-do count was inflated (2026-12-03): v_open_action_items and both digests counted every open item,
-- including ones owned by other people on shared calls (Priyanka, Venkey, Arun, Ritesh, ...).
-- Nothing is deleted. Each open item is now classified:
--   mine   = owner matches one of private.app_settings.owner_aliases (case-insensitive), or an attendee of that
--            call whose role is 'internal' (Fathom marks your own team that way), or the item has no owner
--   others = everyone else
-- v_open_action_items gains owner_scope ('mine' | 'others') and is_mine columns (filter: ?is_mine=eq.true).
-- Daily and weekly digests count only mine; others are reported separately.

alter table private.app_settings
  add column if not exists owner_aliases text[] not null
    default array['me', 'billionaire stance', 'consultant (me)'];
comment on column private.app_settings.owner_aliases is
  'Lower-case names that mean "me" as an action-item owner. Edit to add aliases.';

create or replace function public.action_owner_scope(p_owner text, p_attendees jsonb default '[]'::jsonb)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when nullif(btrim(p_owner), '') is null then 'mine'
    when lower(btrim(p_owner)) = any (coalesce((select s.owner_aliases from private.app_settings s where s.id), '{}'))
      then 'mine'
    when exists (select 1 from jsonb_array_elements(coalesce(p_attendees, '[]'::jsonb)) a
                  where lower(a->>'role') = 'internal' and lower(btrim(a->>'name')) = lower(btrim(p_owner)))
      then 'mine'
    else 'others'
  end;
$$;
revoke all on function public.action_owner_scope(text, jsonb) from public, anon;
grant execute on function public.action_owner_scope(text, jsonb) to authenticated, service_role;

create or replace view public.v_open_action_items
with (security_invoker = true) as
select a.value ->> 'id'   as action_item_id,
       a.value ->> 'text' as text,
       a.value ->> 'owner' as owner,
       public.try_date(a.value ->> 'due') as due_date,
       a.value ->> 'due' as due_raw,
       coalesce(public.try_date(a.value ->> 'due') < current_date, false) as overdue,
       current_date - coalesce(k.call_date, n.note_date) as days_open,
       k.client_id,
       c.name as client_name,
       k.id as call_id,
       coalesce(k.call_date, n.note_date) as call_date,
       n.id as note_id,
       n.title as note_title,
       s.url as source_url,
       public.action_owner_scope(a.value ->> 'owner', k.attendees) as owner_scope,
       public.action_owner_scope(a.value ->> 'owner', k.attendees) = 'mine' as is_mine
  from public.calls k
 cross join lateral jsonb_array_elements(k.action_items) a(value)
  left join public.notes n on n.id = k.note_id
  left join public.sources s on s.id = k.source_id
  left join public.clients c on c.id = k.client_id
 where coalesce((a.value ->> 'done')::boolean, false) = false
 order by coalesce(public.try_date(a.value ->> 'due') < current_date, false) desc,
          public.try_date(a.value ->> 'due'),
          coalesce(k.call_date, n.note_date) desc;

-- Daily digest: count only my open items; others separately.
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
    select count(*) filter (where o.is_mine)                 as mine,
           count(*) filter (where o.is_mine and o.overdue)   as mine_overdue,
           count(*) filter (where not o.is_mine)             as others
    from public.v_open_action_items o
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
    'open_action_items', (select mine from open_items),
    'overdue_action_items', (select mine_overdue from open_items),
    'others_open_action_items', (select others from open_items),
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

  v_summary := format('%s new note(s)%s; %s client(s) touched; %s open action item(s) of mine (%s overdue), %s owned by others; %s secret(s) redacted; %s error(s).',
    v_content->>'new_notes_count',
    case when (v_content->'by_type') <> '{}'::jsonb
         then ' (' || (select string_agg(key || ': ' || value, ', ') from jsonb_each_text(v_content->'by_type')) || ')'
         else '' end,
    jsonb_array_length(v_content->'clients_touched'),
    v_content->>'open_action_items',
    v_content->>'overdue_action_items',
    v_content->>'others_open_action_items',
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

-- Weekly review data: my items drive the counts and priorities; others listed separately.
create or replace function public.weekly_review_data(p_start date, p_end date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_from timestamptz := (p_start::timestamp)     at time zone 'Europe/Belgrade';
  v_to   timestamptz := ((p_end + 1)::timestamp) at time zone 'Europe/Belgrade';
  v jsonb;
begin
  with new_notes as (
    select n.id, n.title, n.note_date, n.summary, n.client_id, coalesce(s.type, 'other') as type, s.url
    from public.notes n
    left join public.sources s on s.id = n.source_id
    where n.created_at >= v_from and n.created_at < v_to
  ),
  logs as (
    select coalesce(sum((l.details->>'redactions')::int) filter (where l.event = 'secret_redacted'), 0) as redactions,
           count(*) filter (where l.level = 'error') as errors
    from public.ingest_log l
    where l.created_at >= v_from and l.created_at < v_to
  )
  select jsonb_build_object(
    'period', jsonb_build_object('start', p_start, 'end', p_end),
    'new_notes_count', (select count(*) from new_notes),
    'by_type', coalesce((select jsonb_object_agg(type, cnt) from (select type, count(*) cnt from new_notes group by type) t), '{}'::jsonb),
    'new_notes', coalesce((select jsonb_agg(jsonb_build_object('note_id', id, 'title', title, 'date', note_date,
                                                               'type', type, 'summary', summary, 'url', url)
                                            order by note_date desc)
                           from (select * from new_notes order by note_date desc limit 100) x), '[]'::jsonb),
    'clients_touched', coalesce((
        select jsonb_agg(jsonb_build_object('client_id', c.id, 'name', c.name, 'status', c.status, 'new_notes', x.cnt)
                         order by x.cnt desc)
        from (select client_id, count(*) cnt from new_notes where client_id is not null group by client_id) x
        join public.clients c on c.id = x.client_id), '[]'::jsonb),
    'open_action_items_count', (select count(*) from public.v_open_action_items where is_mine),
    'overdue_action_items_count', (select count(*) from public.v_open_action_items where is_mine and overdue),
    'open_action_items', coalesce((select jsonb_agg(to_jsonb(o))
                                   from (select * from public.v_open_action_items where is_mine limit 100) o), '[]'::jsonb),
    'others_open_action_items_count', (select count(*) from public.v_open_action_items where not is_mine),
    'others_open_action_items', coalesce((select jsonb_agg(to_jsonb(o))
                                          from (select * from public.v_open_action_items where not is_mine limit 100) o), '[]'::jsonb),
    'needs_attention_count', (select count(*) from public.v_untagged_or_stale),
    'needs_attention', coalesce((select jsonb_agg(jsonb_build_object('note_id', note_id, 'title', title,
                                                                     'date', note_date, 'reasons', reasons))
                                 from (select * from public.v_untagged_or_stale limit 100) a), '[]'::jsonb),
    'secrets_redacted', (select redactions from logs),
    'errors', (select errors from logs)
  ) into v;
  return v;
end;
$$;
revoke all on function public.weekly_review_data(date, date) from public, anon;
grant execute on function public.weekly_review_data(date, date) to authenticated, service_role;
