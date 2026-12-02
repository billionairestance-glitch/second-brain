-- Phase 5: saved views. All are SECURITY INVOKER (RLS of the caller applies) and not visible to anon.
-- Every row carries note_id (+ url where there is a source) so it links back to the original.

-- Last 30 days of notes, with tags (grouped by kind) and client.
create or replace view public.v_recent_notes
with (security_invoker = true) as
select
  n.id            as note_id,
  n.note_date,
  n.title,
  n.summary,
  s.type          as source_type,
  s.origin        as source_origin,
  s.url           as source_url,
  n.client_id,
  c.name          as client_name,
  coalesce(array_agg(t.name order by t.name) filter (where t.kind = 'topic'),  '{}') as topic_tags,
  coalesce(array_agg(t.name order by t.name) filter (where t.kind = 'source'), '{}') as source_tags,
  coalesce(array_agg(t.name order by t.name) filter (where t.kind = 'date'),   '{}') as date_tags,
  coalesce(array_agg(t.name order by t.name) filter (where t.kind = 'custom'), '{}') as custom_tags,
  (n.embedded_at is not null and n.embedded_at >= n.content_updated_at) as is_embedded,
  (n.tagged_at   is not null and n.tagged_at   >= n.content_updated_at) as is_auto_tagged,
  n.created_at
from public.notes n
left join public.sources s   on s.id = n.source_id
left join public.clients c   on c.id = n.client_id
left join public.note_tags nt on nt.note_id = n.id
left join public.tags t      on t.id = nt.tag_id
where n.note_date >= current_date - 30
group by n.id, s.id, c.id
order by n.note_date desc, n.created_at desc;

-- Everything per client, newest first: notes of every type + frameworks applied.
create or replace view public.v_client_timeline
with (security_invoker = true) as
select * from (
  select
    c.id                    as client_id,
    c.name                  as client_name,
    c.status                as client_status,
    n.note_date             as event_date,
    'note'::text            as event_type,
    coalesce(s.type, 'other') as source_type,
    n.title,
    n.summary,
    n.id                    as note_id,
    s.url                   as source_url,
    k.id                    as call_id,
    null::uuid              as framework_id,
    n.created_at
  from public.clients c
  join public.notes n        on n.client_id = c.id
  left join public.sources s on s.id = n.source_id
  left join public.calls k   on k.note_id = n.id
  union all
  select
    c.id, c.name, c.status,
    cf.applied_at,
    'framework_applied',
    'framework',
    f.name,
    coalesce(cf.notes, f.use_when),
    f.note_id,
    null,
    null,
    f.id,
    cf.created_at
  from public.client_frameworks cf
  join public.clients c    on c.id = cf.client_id
  join public.frameworks f on f.id = cf.framework_id
) e
order by client_name, event_date desc, created_at desc;

-- Action items from calls that are not done yet (overdue first).
create or replace view public.v_open_action_items
with (security_invoker = true) as
select
  a->>'id'                                     as action_item_id,
  a->>'text'                                   as text,
  a->>'owner'                                  as owner,
  public.try_date(a->>'due')                   as due_date,
  a->>'due'                                    as due_raw,
  coalesce(public.try_date(a->>'due') < current_date, false) as overdue,
  current_date - coalesce(k.call_date, n.note_date) as days_open,
  k.client_id,
  c.name                                       as client_name,
  k.id                                         as call_id,
  coalesce(k.call_date, n.note_date)           as call_date,
  n.id                                         as note_id,
  n.title                                      as note_title,
  s.url                                        as source_url
from public.calls k
cross join lateral jsonb_array_elements(k.action_items) a
left join public.notes n   on n.id = k.note_id
left join public.sources s on s.id = k.source_id
left join public.clients c on c.id = k.client_id
where coalesce((a->>'done')::boolean, false) = false
order by overdue desc, due_date nulls last, call_date desc;

-- Frameworks with their linked offers and how often they've been used with clients.
create or replace view public.v_frameworks_library
with (security_invoker = true) as
select
  f.id               as framework_id,
  f.name,
  f.description,
  f.use_when,
  f.note_id,
  s.url              as source_url,
  coalesce((select jsonb_agg(jsonb_build_object('offer_id', o.id, 'name', o.name, 'price_range', o.price_range) order by o.name)
            from public.framework_offers fo join public.offers o on o.id = fo.offer_id
            where fo.framework_id = f.id), '[]'::jsonb)                       as linked_offers,
  (select count(*) from public.client_frameworks cf where cf.framework_id = f.id)        as usage_count,
  (select max(cf.applied_at) from public.client_frameworks cf where cf.framework_id = f.id) as last_used,
  coalesce((select array_agg(c.name order by c.name)
            from public.client_frameworks cf join public.clients c on c.id = cf.client_id
            where cf.framework_id = f.id), '{}')                             as used_with_clients,
  coalesce((select array_agg(t.name order by t.name)
            from public.note_tags nt join public.tags t on t.id = nt.tag_id
            where nt.note_id = f.note_id and t.kind = 'topic'), '{}')         as topic_tags,
  f.updated_at
from public.frameworks f
left join public.notes n   on n.id = f.note_id
left join public.sources s on s.id = n.source_id
order by usage_count desc, f.name;

-- Notes that need attention (feeds the weekly review). One row per note, with reasons.
create or replace view public.v_untagged_or_stale
with (security_invoker = true) as
select * from (
  select
    n.id          as note_id,
    n.title,
    n.note_date,
    coalesce(s.type, 'other') as source_type,
    s.url         as source_url,
    n.client_id,
    array_remove(array[
      case when not exists (select 1 from public.note_tags nt join public.tags t on t.id = nt.tag_id
                            where nt.note_id = n.id and t.kind = 'topic') then 'no_topic_tags' end,
      case when n.embedded_at is null then 'not_embedded'
           when n.content_updated_at > n.embedded_at then 'embedding_stale' end,
      case when exists (select 1 from public.chunks ch where ch.note_id = n.id and ch.embedding is null)
           then 'chunks_missing_embedding' end,
      case when n.tagged_at is null then 'not_auto_tagged'
           when n.content_updated_at > n.tagged_at then 'tags_stale' end,
      case when n.summary is null then 'no_summary' end,
      case when n.client_id is null and s.type in ('call', 'meeting_note') then 'call_without_client' end,
      case when length(n.body) < 200 then 'very_short' end
    ], null) as reasons,
    n.updated_at
  from public.notes n
  left join public.sources s on s.id = n.source_id
) x
where cardinality(x.reasons) > 0
order by x.note_date desc;

-- Views: owner (via RLS) + service role; never anon.
revoke all on public.v_recent_notes, public.v_client_timeline, public.v_open_action_items,
              public.v_frameworks_library, public.v_untagged_or_stale from anon, public;
grant select on public.v_recent_notes, public.v_client_timeline, public.v_open_action_items,
                public.v_frameworks_library, public.v_untagged_or_stale to authenticated, service_role;

-- Close (or reopen) an action item without hand-editing JSON.
create or replace function public.set_action_item_done(p_call_id uuid, p_item_id text, p_done boolean default true)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with upd as (
    update public.calls k
       set action_items = (
         select jsonb_agg(case when a->>'id' = p_item_id
                               then a || jsonb_build_object('done', p_done, 'done_at', case when p_done then to_jsonb(now()) else 'null'::jsonb end)
                               else a end
                          order by ord)
         from jsonb_array_elements(k.action_items) with ordinality as e(a, ord))
     where k.id = p_call_id
       and exists (select 1 from jsonb_array_elements(k.action_items) a where a->>'id' = p_item_id)
    returning 1)
  select exists (select 1 from upd);
$$;
revoke all on function public.set_action_item_done(uuid, text, boolean) from public, anon;
grant execute on function public.set_action_item_done(uuid, text, boolean) to authenticated, service_role;

-- weekly_review_data now reads "needs attention" from v_untagged_or_stale (one definition).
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
    'open_action_items_count', (select count(*) from public.v_open_action_items),
    'overdue_action_items_count', (select count(*) from public.v_open_action_items where overdue),
    'open_action_items', coalesce((select jsonb_agg(to_jsonb(o))
                                   from (select * from public.v_open_action_items limit 100) o), '[]'::jsonb),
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
