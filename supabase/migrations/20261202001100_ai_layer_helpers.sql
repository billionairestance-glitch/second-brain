-- Phase 4: data helpers for pre-call-brief and weekly-review, plus the weekly schedule.
-- SECURITY INVOKER: RLS applies to signed-in callers; Edge Functions with a secret use service role.

-- Safe date parse for model-extracted due dates ("2026-02-30" or "next week" -> null instead of an error).
create or replace function public.try_date(p text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  return case when p ~ '^\d{4}-\d{2}-\d{2}$' then p::date end;
exception when others then
  return null;
end;
$$;
grant execute on function public.try_date(text) to authenticated, service_role;

-- Everything about one client, with note ids + urls so every item links back to its source.
create or replace function public.client_brief_data(p_client_id uuid, p_calls int default 5)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'client', (select to_jsonb(c) - 'owner_id' from public.clients c where c.id = p_client_id),

    'recent_calls', coalesce((
      select jsonb_agg(x.j order by x.d desc) from (
        select coalesce(k.call_date, n.note_date) as d,
               jsonb_build_object(
                 'call_id', k.id, 'note_id', n.id, 'title', n.title,
                 'date', coalesce(k.call_date, n.note_date), 'summary', n.summary,
                 'source_type', s.type, 'url', s.url,
                 'attendees', k.attendees, 'decisions', k.decisions) as j
        from public.calls k
        left join public.notes n   on n.id = k.note_id
        left join public.sources s on s.id = k.source_id
        where k.client_id = p_client_id
        order by coalesce(k.call_date, n.note_date) desc nulls last
        limit greatest(p_calls, 1)
      ) x), '[]'::jsonb),

    'open_action_items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a->>'id', 'text', a->>'text', 'owner', a->>'owner', 'due', a->>'due',
               'overdue', coalesce(public.try_date(a->>'due') < current_date, false),
               'note_id', n.id, 'title', n.title, 'date', coalesce(k.call_date, n.note_date), 'url', s.url)
             order by coalesce(k.call_date, n.note_date) desc)
      from public.calls k
      cross join lateral jsonb_array_elements(k.action_items) a
      left join public.notes n   on n.id = k.note_id
      left join public.sources s on s.id = k.source_id
      where k.client_id = p_client_id
        and coalesce((a->>'done')::boolean, false) = false), '[]'::jsonb),

    'decisions', coalesce((
      select jsonb_agg(x.j order by x.d desc) from (
        select coalesce(k.call_date, n.note_date) as d,
               jsonb_build_object('text', dcs->>'text', 'context', dcs->>'context',
                                  'note_id', n.id, 'title', n.title,
                                  'date', coalesce(k.call_date, n.note_date), 'url', s.url) as j
        from public.calls k
        cross join lateral jsonb_array_elements(k.decisions) dcs
        left join public.notes n   on n.id = k.note_id
        left join public.sources s on s.id = k.source_id
        where k.client_id = p_client_id
        order by coalesce(k.call_date, n.note_date) desc nulls last
        limit 30
      ) x), '[]'::jsonb),

    'other_notes', coalesce((
      select jsonb_agg(x.j order by x.d desc) from (
        select n.note_date as d,
               jsonb_build_object('note_id', n.id, 'title', n.title, 'date', n.note_date,
                                  'summary', n.summary, 'source_type', s.type, 'url', s.url) as j
        from public.notes n
        left join public.sources s on s.id = n.source_id
        where n.client_id = p_client_id
          and not exists (select 1 from public.calls k where k.note_id = n.id)
        order by n.note_date desc
        limit 10
      ) x), '[]'::jsonb),

    'linked_frameworks', coalesce((
      select jsonb_agg(jsonb_build_object('framework_id', f.id, 'name', f.name, 'use_when', f.use_when,
                                          'applied_at', cf.applied_at, 'note_id', f.note_id)
             order by cf.applied_at desc)
      from public.client_frameworks cf
      join public.frameworks f on f.id = cf.framework_id
      where cf.client_id = p_client_id), '[]'::jsonb)
  );
$$;
revoke all on function public.client_brief_data(uuid, int) from public, anon;
grant execute on function public.client_brief_data(uuid, int) to authenticated, service_role;

-- Everything the weekly review needs for [p_start, p_end] (Belgrade dates, inclusive).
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
  open_items as (
    select a->>'id' as id, a->>'text' as text, a->>'owner' as owner, a->>'due' as due,
           coalesce(public.try_date(a->>'due') < current_date, false) as overdue,
           c.name as client, n.id as note_id, n.title, coalesce(k.call_date, n.note_date) as date, s.url
    from public.calls k
    cross join lateral jsonb_array_elements(k.action_items) a
    left join public.notes n   on n.id = k.note_id
    left join public.sources s on s.id = k.source_id
    left join public.clients c on c.id = k.client_id
    where coalesce((a->>'done')::boolean, false) = false
  ),
  attention as (
    select n.id as note_id, n.title, n.note_date,
           array_remove(array[
             case when not exists (select 1 from public.note_tags nt join public.tags t on t.id = nt.tag_id
                                   where nt.note_id = n.id and t.kind = 'topic') then 'no_topic_tags' end,
             case when n.embedded_at is null then 'not_embedded'
                  when n.content_updated_at > n.embedded_at then 'embedding_stale' end,
             case when n.tagged_at is null then 'not_auto_tagged'
                  when n.content_updated_at > n.tagged_at then 'tags_stale' end,
             case when n.summary is null then 'no_summary' end,
             case when n.client_id is null and s.type in ('call', 'meeting_note') then 'call_without_client' end,
             case when length(n.body) < 200 then 'very_short' end
           ], null) as reasons
    from public.notes n
    left join public.sources s on s.id = n.source_id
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
    'open_action_items_count', (select count(*) from open_items),
    'overdue_action_items_count', (select count(*) from open_items where overdue),
    'open_action_items', coalesce((select jsonb_agg(to_jsonb(o) order by o.overdue desc, o.due nulls last, o.date desc)
                                   from (select * from open_items limit 100) o), '[]'::jsonb),
    'needs_attention_count', (select count(*) from attention where cardinality(reasons) > 0),
    'needs_attention', coalesce((select jsonb_agg(jsonb_build_object('note_id', note_id, 'title', title,
                                                                     'date', note_date, 'reasons', reasons)
                                                  order by note_date desc)
                                 from (select * from attention where cardinality(reasons) > 0
                                       order by note_date desc limit 100) a), '[]'::jsonb),
    'secrets_redacted', (select redactions from logs),
    'errors', (select errors from logs)
  ) into v;
  return v;
end;
$$;
revoke all on function public.weekly_review_data(date, date) from public, anon;
grant execute on function public.weekly_review_data(date, date) to authenticated, service_role;

-- Weekly review: Mondays 08:00 Europe/Belgrade (06:00 or 07:00 UTC depending on DST; guard picks one).
create or replace function private.run_weekly_review(force boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not force and extract(hour from (now() at time zone 'Europe/Belgrade')) <> 8 then
    return null;
  end if;
  return private.invoke_edge_function('weekly-review', jsonb_build_object('trigger', case when force then 'manual' else 'cron' end));
end;
$$;
revoke all on function private.run_weekly_review(boolean) from public, anon, authenticated;

select cron.schedule('second-brain-weekly-review', '0 6,7 * * 1', $$select private.run_weekly_review();$$);
