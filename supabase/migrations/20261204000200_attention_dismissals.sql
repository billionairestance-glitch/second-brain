-- "Needs attention" Done button (2026-12-04)
-- A dismissal hides one reason for one note until the note's content changes again (content_updated_at).
-- content_updated_at is used rather than updated_at, because updated_at also moves when the nightly job
-- embeds or tags a note, which would bring dismissed reasons back for no visible reason.
-- weekly_review_data and the dashboard read v_untagged_or_stale, so they use the filtered list automatically.

create table public.attention_dismissals (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  note_id      uuid not null references public.notes(id) on delete cascade,
  reason       text not null,
  dismissed_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (note_id, reason)
);
create index attention_dismissals_owner_id_idx on public.attention_dismissals (owner_id);

create trigger set_owner_id before insert on public.attention_dismissals
  for each row execute function private.set_owner_id();
create trigger set_updated_at before update on public.attention_dismissals
  for each row execute function private.set_updated_at();
alter table public.attention_dismissals enable row level security;
revoke all on table public.attention_dismissals from anon;
create policy attention_dismissals_owner_all on public.attention_dismissals for all to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy attention_dismissals_service_role_all on public.attention_dismissals for all to service_role
  using (true) with check (true);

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
  ) x
) y
where cardinality(reasons) > 0
order by note_date desc;

-- One call from the UI: dismiss (or re-dismiss) every current reason of a note, or one reason.
create or replace function public.dismiss_attention(p_note_id uuid, p_reason text default null)
returns integer
language sql
security invoker
set search_path = ''
as $$
  with r as (
    select unnest(v.reasons) as reason from public.v_untagged_or_stale v where v.note_id = p_note_id
  ), ins as (
    insert into public.attention_dismissals (note_id, reason, dismissed_at)
    select p_note_id, r.reason, now() from r where p_reason is null or r.reason = p_reason
    on conflict (note_id, reason) do update set dismissed_at = now()
    returning 1
  )
  select count(*)::int from ins;
$$;
revoke all on function public.dismiss_attention(uuid, text) from public, anon;
grant execute on function public.dismiss_attention(uuid, text) to authenticated, service_role;
