-- Phase 1.4: calls metadata, tags, ingest_log, digests

create table public.calls (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id    uuid references public.clients(id) on delete set null,
  source_id    uuid unique references public.sources(id) on delete cascade,
  note_id      uuid references public.notes(id) on delete set null,
  call_date    date,
  attendees    jsonb not null default '[]'::jsonb,   -- [{name, email, role}]
  action_items jsonb not null default '[]'::jsonb,   -- [{id, text, owner, due, done}]
  decisions    jsonb not null default '[]'::jsonb,   -- [{text, context}]
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint calls_attendees_is_array    check (jsonb_typeof(attendees) = 'array'),
  constraint calls_action_items_is_array check (jsonb_typeof(action_items) = 'array'),
  constraint calls_decisions_is_array    check (jsonb_typeof(decisions) = 'array')
);
comment on table public.calls is 'Meeting-specific metadata. action_items[].done=false drives v_open_action_items.';

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  kind       text not null check (kind in ('topic','source','date','custom')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tags_owner_name_kind_key unique (owner_id, name, kind)
);
comment on table public.tags is 'source/date tags are deterministic; topic tags come from auto-tag (AI); custom = manual.';

create table public.note_tags (
  note_id    uuid not null references public.notes(id) on delete cascade,
  tag_id     uuid not null references public.tags(id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  added_by   text not null default 'manual' check (added_by in ('system','ai','manual')),
  created_at timestamptz not null default now(),
  primary key (note_id, tag_id)
);

create table public.ingest_log (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  level       text not null default 'info' check (level in ('info','warn','error')),
  event       text not null,                 -- e.g. secret_redacted, duplicate_skipped, ingested, embed_failed
  source_id   uuid references public.sources(id) on delete set null,
  origin      text,
  external_id text,
  details     jsonb not null default '{}'::jsonb,  -- NEVER the secret itself: only pattern names + counts
  created_at  timestamptz not null default now()
);
comment on table public.ingest_log is 'Audit trail for ingestion and jobs. Must never contain secret values.';

create table public.digests (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('daily','weekly')),
  period_start date not null,
  period_end   date not null,
  summary      text,
  content      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint digests_owner_kind_period_key unique (owner_id, kind, period_start)  -- idempotent upserts
);
