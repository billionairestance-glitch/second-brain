-- Phase 7 (backstop): "no secrets in notes" enforced in the database too, for every write path
-- (SQL editor, MCP, REST API, ingest). The ingest function's TypeScript scanner stays the first,
-- broader line of defence; this trigger covers the high-confidence formats on direct writes.
-- Hits are logged to ingest_log as 'secret_redacted_db' with counts only, never values.

create or replace function private.redact_secrets(p text, out redacted text, out hits int)
language plpgsql
immutable
set search_path = ''
as $$
declare
  r record;
  n int;
begin
  redacted := p;
  hits := 0;
  if p is null or p = '' then
    return;
  end if;
  for r in
    select * from (values
      ('-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[^-]*-----END [A-Z0-9 ]*PRIVATE KEY-----', '[REDACTED_SECRET]', ''),
      ('\msk-ant-[A-Za-z0-9_-]{20,}',                                  '[REDACTED_SECRET]', ''),
      ('\msk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}',              '[REDACTED_SECRET]', ''),
      ('\m(sk|rk)_(live|test)_[A-Za-z0-9]{16,}',                       '[REDACTED_SECRET]', ''),
      ('\m(AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\M',                   '[REDACTED_SECRET]', ''),
      ('\mgh[pousr]_[A-Za-z0-9]{30,}',                                 '[REDACTED_SECRET]', ''),
      ('\mgithub_pat_[A-Za-z0-9_]{22,}',                               '[REDACTED_SECRET]', ''),
      ('\mglpat-[A-Za-z0-9_-]{20,}',                                   '[REDACTED_SECRET]', ''),
      ('\mxox[abposr]-[A-Za-z0-9-]{10,}',                              '[REDACTED_SECRET]', ''),
      ('https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+',           '[REDACTED_SECRET]', ''),
      ('\mAIza[0-9A-Za-z_-]{35}',                                      '[REDACTED_SECRET]', ''),
      ('\msb_secret_[A-Za-z0-9_-]{20,}',                               '[REDACTED_SECRET]', ''),
      ('\msbp_[a-f0-9]{40}',                                           '[REDACTED_SECRET]', ''),
      ('\mSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}',                 '[REDACTED_SECRET]', ''),
      ('\meyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}', '[REDACTED_SECRET]', ''),
      ('(\mBearer\s+)[A-Za-z0-9._~+/-]{20,}=*',                        '\1[REDACTED_SECRET]', ''),
      -- user:password@host -> keep user and host
      ('(\m[a-z][a-z0-9+.-]*://[^\s:@/]+:)[^\s@/\[][^\s@/]*@',          '\1[REDACTED_SECRET]@', 'i'),
      -- "password: x", "the password is x" (value must not already be redacted)
      ('(\m(password|passwd|passcode|pwd)\s*(is|=|:)\s*["'']?)[^\s"'',;\[][^\s"'',;]{5,}', '\1[REDACTED_SECRET]', 'i')
    ) v(pat, rep, flags)
  loop
    n := regexp_count(redacted, r.pat, 1, r.flags);
    if n > 0 then
      redacted := regexp_replace(redacted, r.pat, r.rep, 'g' || r.flags);
      hits := hits + n;
    end if;
  end loop;
end;
$$;
revoke all on function private.redact_secrets(text) from public, anon, authenticated;

create or replace function private.redact_row_secrets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  res record;
  total int := 0;
begin
  if tg_table_name = 'notes' then
    select * into res from private.redact_secrets(new.title);   new.title   := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.summary); new.summary := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.body);    new.body    := res.redacted; total := total + res.hits;
  elsif tg_table_name = 'sources' then
    select * into res from private.redact_secrets(new.raw_content); new.raw_content := res.redacted; total := total + res.hits;
  elsif tg_table_name = 'chunks' then
    select * into res from private.redact_secrets(new.content); new.content := res.redacted; total := total + res.hits;
  end if;

  if total > 0 then
    -- row may not exist yet (BEFORE INSERT), so reference it in details, not via FK
    insert into public.ingest_log (owner_id, level, event, details)
    values (new.owner_id, 'warn', 'secret_redacted_db',
            jsonb_build_object('table', tg_table_name, 'row_id', new.id, 'op', tg_op, 'redactions', total));
  end if;
  return new;
end;
$$;
revoke all on function private.redact_row_secrets() from public, anon, authenticated;

-- "zz_" so it fires after set_owner_id (BEFORE triggers run in name order).
create trigger zz_redact_secrets before insert or update of title, summary, body on public.notes
  for each row execute function private.redact_row_secrets();
create trigger zz_redact_secrets before insert or update of raw_content on public.sources
  for each row execute function private.redact_row_secrets();
create trigger zz_redact_secrets before insert or update of content on public.chunks
  for each row execute function private.redact_row_secrets();
