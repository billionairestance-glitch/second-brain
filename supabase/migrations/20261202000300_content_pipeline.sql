-- Phase 1.3: sources -> notes -> chunks (pgvector, gte-small = 384 dims)

create table public.sources (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type         text not null check (type in ('call','meeting_note','framework','offer','doc','other')),
  origin       text not null default 'manual',          -- fathom, notion, manual, webhook, ...
  external_id  text,
  url          text,
  client_id    uuid references public.clients(id) on delete set null,
  occurred_at  timestamptz,
  raw_content  text,                                     -- already secret-redacted by the ingest function
  content_hash text not null,                            -- sha256 of normalised content, for dedup
  ingested_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint sources_owner_hash_key unique (owner_id, content_hash),
  constraint sources_owner_origin_external_key unique (owner_id, origin, external_id)
);
comment on table public.sources is 'Raw ingested items. Dedup on content_hash and (origin, external_id).';

create table public.notes (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_id          uuid references public.sources(id) on delete cascade,
  client_id          uuid references public.clients(id) on delete set null,
  title              text not null,
  summary            text,
  body               text not null,
  note_date          date not null default current_date,
  content_updated_at timestamptz not null default now(),  -- bumped when title/body change
  embedded_at        timestamptz,                         -- last time chunks were (re)built + embedded
  tagged_at          timestamptz,                         -- last time auto-tag ran
  fts                tsvector generated always as (
                       setweight(to_tsvector('english'::regconfig, coalesce(title, '')),   'A') ||
                       setweight(to_tsvector('english'::regconfig, coalesce(summary, '')), 'B') ||
                       setweight(to_tsvector('english'::regconfig, coalesce(body, '')),    'C')
                     ) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
comment on table public.notes is 'Clean, human-readable unit. needs re-embed when content_updated_at > embedded_at.';

create table public.chunks (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  note_id         uuid not null references public.notes(id) on delete cascade,
  chunk_index     int  not null,
  content         text not null,
  token_count     int,
  embedding       extensions.vector(384),
  embedding_model text default 'gte-small',
  embedded_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint chunks_note_index_key unique (note_id, chunk_index)
);
comment on table public.chunks is 'Retrieval chunks (~500-800 tokens, small overlap). embedding null = pending.';

-- Frameworks and offers get a searchable note so pre-call-brief can match them semantically.
alter table public.frameworks add column note_id uuid unique references public.notes(id) on delete set null;
alter table public.offers     add column note_id uuid unique references public.notes(id) on delete set null;
