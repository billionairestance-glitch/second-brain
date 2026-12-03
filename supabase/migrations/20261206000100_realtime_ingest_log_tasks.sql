-- HUD live stream (2026-12-06): broadcast ingest_log INSERTs and tasks changes over Realtime.
-- RLS still applies to Realtime, so the browser only receives the signed-in owner's rows.
alter publication supabase_realtime add table public.ingest_log, public.tasks;
