-- Phase 2.1: keyword index at chunk level so hybrid_search can fuse vector + full-text per passage.
alter table public.chunks
  add column fts tsvector generated always as (to_tsvector('english'::regconfig, content)) stored;

create index chunks_fts_idx on public.chunks using gin (fts);
