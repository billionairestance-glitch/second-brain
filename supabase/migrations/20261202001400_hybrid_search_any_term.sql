-- Phase 7 fix: keyword half of hybrid_search used AND across all words (websearch_to_tsquery),
-- so a natural question like "Growth Sprint price per month start date" matched nothing when one
-- word ("date") was absent. For plain queries we now match ANY term and let ts_rank_cd rank notes
-- with more matching terms higher. Queries using explicit web-search syntax (quotes, -exclusions,
-- "or") keep their exact websearch_to_tsquery meaning.

create or replace function public.hybrid_search(
  query_text       text,
  query_embedding  extensions.vector(384) default null,
  match_count      int     default 10,
  filter_client_id uuid    default null,
  filter_tags      text[]  default null,
  date_from        date    default null,
  date_to          date    default null,
  full_text_weight float   default 1.0,
  semantic_weight  float   default 1.0,
  rrf_k            int     default 50
)
returns table (
  chunk_id      uuid,
  note_id       uuid,
  chunk_index   int,
  content       text,
  score         float,
  similarity    float,
  keyword_rank  int,
  semantic_rank int,
  note_title    text,
  note_date     date,
  client_id     uuid,
  source_id     uuid,
  source_type   text,
  source_origin text,
  source_url    text
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_q    text    := coalesce(query_text, '');
  v_tsq  tsquery := websearch_to_tsquery('english'::regconfig, v_q);
  v_pool int     := least(greatest(match_count, 1), 50) * 3;
begin
  -- Plain natural-language query -> OR the terms (any-match), ranked by how many match.
  if v_q !~ '["]' and v_q !~ '(^|\s)-\S' and v_q !~* '\mor\M' and numnode(v_tsq) > 1 then
    v_tsq := replace(v_tsq::text, ' & ', ' | ')::tsquery;
  end if;

  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
  with
  scoped as (
    select n.id as sc_note_id
    from public.notes n
    where (filter_client_id is null or n.client_id = filter_client_id)
      and (date_from is null or n.note_date >= date_from)
      and (date_to   is null or n.note_date <= date_to)
      and (filter_tags is null or cardinality(filter_tags) = 0 or exists (
            select 1 from public.note_tags nt
            join public.tags t on t.id = nt.tag_id
            where nt.note_id = n.id and t.name = any (filter_tags)))
  ),
  full_text as (
    select c.id as ft_id,
           (row_number() over (order by ts_rank_cd(c.fts, v_tsq, 32) desc))::int as ft_rank
    from public.chunks c
    where c.note_id in (select sc_note_id from scoped)
      and c.fts @@ v_tsq
    order by 2
    limit v_pool
  ),
  semantic as (
    select c.id as se_id,
           (row_number() over (order by c.embedding operator(extensions.<=>) query_embedding))::int as se_rank,
           (1 - (c.embedding operator(extensions.<=>) query_embedding))::float as se_similarity
    from public.chunks c
    where query_embedding is not null
      and c.embedding is not null
      and c.note_id in (select sc_note_id from scoped)
    order by c.embedding operator(extensions.<=>) query_embedding
    limit v_pool
  )
  select
    c.id,
    n.id,
    c.chunk_index,
    c.content,
    ( coalesce(full_text_weight / (rrf_k + ft.ft_rank), 0.0)
    + coalesce(semantic_weight  / (rrf_k + se.se_rank), 0.0) )::float,
    se.se_similarity,
    ft.ft_rank,
    se.se_rank,
    n.title,
    n.note_date,
    n.client_id,
    s.id,
    s.type,
    s.origin,
    s.url
  from full_text ft
  full outer join semantic se on se.se_id = ft.ft_id
  join public.chunks c       on c.id = coalesce(ft.ft_id, se.se_id)
  join public.notes n        on n.id = c.note_id
  left join public.sources s on s.id = n.source_id
  order by 5 desc
  limit least(greatest(match_count, 1), 50);
end;
$$;
