-- Batched embeddings. gte-small inference is CPU-heavy and Edge Functions have a per-request
-- CPU budget, so long transcripts are chunked first and embedded by the embed-worker in small
-- batches (it re-invokes itself until the backlog is empty).

-- Start the embed-worker if anything is pending. Called by ingest / nightly-update (service role)
-- and by the cron safety net below. Uses the Vault-backed internal secret via pg_net.
create or replace function public.request_embedding_run()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.chunks where embedding is null) then
    return false;
  end if;
  perform private.invoke_edge_function('embed-worker', '{"hop":0}'::jsonb, 60000);
  return true;
end;
$$;
revoke all on function public.request_embedding_run() from public, anon, authenticated;
grant execute on function public.request_embedding_run() to service_role;

-- Safety net: every 5 minutes, only does anything when chunks are waiting for embeddings.
select cron.schedule('second-brain-embed-backlog', '*/5 * * * *', $$select public.request_embedding_run();$$);

-- "is_embedded" now also requires every chunk to have its embedding.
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
  (n.embedded_at is not null and n.embedded_at >= n.content_updated_at
     and not exists (select 1 from public.chunks ch where ch.note_id = n.id and ch.embedding is null)) as is_embedded,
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
