-- Library AI summaries + "notes are only for calls" (2026-12-05)
-- frameworks / offers: ai_summary = 1-2 sentence Claude summary of the description (filled by ingest, backfilled
-- nightly; stays null while Claude is unavailable). Their backing notes stay (search, embeddings, briefs use them)
-- but are no longer shown as notes, so "needs attention" ignores them.

alter table public.frameworks add column ai_summary text, add column ai_summary_at timestamptz;
alter table public.offers     add column ai_summary text, add column ai_summary_at timestamptz;
comment on column public.frameworks.ai_summary is 'Claude summary of description + use_when; null until generated.';
comment on column public.offers.ai_summary is 'Claude summary of description + ideal_client; null until generated.';

create or replace view public.v_untagged_or_stale
with (security_invoker = true) as
select note_id, title, note_date, source_type, source_url, client_id, reasons, updated_at
from (
  select x.note_id, x.title, x.note_date, x.source_type, x.source_url, x.client_id, x.updated_at,
         array(select r from unnest(x.all_reasons) r
                where not exists (select 1 from public.attention_dismissals d
                                   where d.note_id = x.note_id and d.reason = r
                                     and d.dismissed_at >= x.content_updated_at)) as reasons
  from (
    select n.id as note_id, n.title, n.note_date, coalesce(s.type, 'other') as source_type, s.url as source_url,
           n.client_id, n.updated_at, n.content_updated_at,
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
           ], null) as all_reasons
    from public.notes n
    left join public.sources s on s.id = n.source_id
    where coalesce(s.type, 'other') not in ('framework', 'offer')
  ) x
) y
where cardinality(reasons) > 0
order by note_date desc;
