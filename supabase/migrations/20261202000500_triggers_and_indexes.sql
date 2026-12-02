-- Phase 1.5: triggers (owner, updated_at, note edit tracking) + indexes

-- Track real content edits on notes so nightly-update re-embeds them.
create or replace function private.track_note_content_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.title is distinct from old.title or new.body is distinct from old.body then
    new.content_updated_at := now();
  end if;
  return new;
end;
$$;

create trigger notes_track_content
  before update on public.notes
  for each row execute function private.track_note_content_change();

do $$
declare
  t text;
begin
  -- owner_id auto-fill + owner_id index on every table
  foreach t in array array[
    'clients','offers','frameworks','framework_offers','client_frameworks',
    'sources','notes','chunks','calls','tags','note_tags','ingest_log','digests'
  ] loop
    execute format(
      'create trigger set_owner_id before insert on public.%I for each row execute function private.set_owner_id()', t);
    execute format('create index %I on public.%I (owner_id)', t || '_owner_id_idx', t);
  end loop;

  -- updated_at on tables that have it
  foreach t in array array[
    'clients','offers','frameworks','sources','notes','chunks','calls','tags','digests'
  ] loop
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
  end loop;
end;
$$;

-- Vector search (cosine)
create index chunks_embedding_hnsw_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);
create index chunks_pending_embedding_idx on public.chunks (note_id) where embedding is null;

-- Full-text search
create index notes_fts_idx on public.notes using gin (fts);

-- Foreign keys + common filters
create index sources_client_id_idx        on public.sources (client_id);
create index sources_type_idx             on public.sources (type);
create index sources_occurred_at_idx      on public.sources (occurred_at desc);
create index notes_source_id_idx          on public.notes (source_id);
create index notes_client_id_idx          on public.notes (client_id);
create index notes_note_date_idx          on public.notes (note_date desc);
create index notes_untagged_idx           on public.notes (created_at) where tagged_at is null;
create index calls_client_id_idx          on public.calls (client_id);
create index calls_note_id_idx            on public.calls (note_id);
create index calls_call_date_idx          on public.calls (call_date desc);
create index tags_kind_idx                on public.tags (kind);
create index note_tags_tag_id_idx         on public.note_tags (tag_id);
create index client_frameworks_fw_id_idx  on public.client_frameworks (framework_id);
create index framework_offers_offer_idx   on public.framework_offers (offer_id);
create index ingest_log_source_id_idx     on public.ingest_log (source_id);
create index ingest_log_created_at_idx    on public.ingest_log (created_at desc);
