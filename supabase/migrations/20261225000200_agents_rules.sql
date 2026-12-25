-- Agents page (2026-12-25), part 2 of 4: rules that hold for every writer, service_role included.
-- The setting brainos.agents_internal = 'on' (transaction-local) marks changes made by these functions themselves.
-- It can not be set through the API.
-- Errors meant for a bot or the owner to read use SQLSTATE BO001; the Edge Function passes only those on.

create or replace function private.agents_internal()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce(current_setting('brainos.agents_internal', true), '') = 'on' $$;

-- True while the owner's account itself is being deleted, so the cascade is not blocked.
create or replace function private.owner_is_gone(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select not exists (select 1 from auth.users u where u.id = p_owner) $$;

create or replace function private.agent_slug(p_owner uuid, p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base text := left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-'), 50);
  v_slug text;
  n int := 1;
begin
  v_base := btrim(v_base, '-');
  if v_base = '' then v_base := 'agent'; end if;
  v_slug := v_base;
  while exists (select 1 from public.agents a where a.owner_id = p_owner and a.slug = v_slug) loop
    n := n + 1;
    v_slug := v_base || '-' || n;
  end loop;
  return v_slug;
end;
$$;

-- ---------- departments ----------
create or replace function private.guard_agent_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('agents:' || new.owner_id, 0));
    if (select count(*) from public.agent_departments d where d.owner_id = new.owner_id) >= 8 then
      raise exception 'The map holds eight departments. Remove one you added to make room.' using errcode = 'BO001';
    end if;
    return new;
  end if;

  if new.owner_id is distinct from old.owner_id or new.key is distinct from old.key or new.is_core is distinct from old.is_core then
    raise exception 'A department''s owner and key can not change' using errcode = 'BO001';
  end if;
  if old.is_core and (new.name, new.short_name) is distinct from (old.name, old.short_name) then
    raise exception 'Core departments can not be renamed' using errcode = 'BO001';
  end if;
  return new;
end;
$$;

-- Leadership and the COO exist before the first other department.
create or replace function private.ensure_leadership(p_owner uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select d.id into v_id from public.agent_departments d where d.owner_id = p_owner and d.key = 'lead';
  if v_id is not null then return v_id; end if;
  insert into public.agent_departments (owner_id, key, is_core, name, about, color, position)
  values (p_owner, 'lead', true, 'Leadership', 'The COO and the head of every department', '#8b7cff', 0)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function private.staff_agent_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead uuid;
  v_name text := 'Head of ' || coalesce(new.short_name, new.name);
begin
  if new.key = 'lead' then
    insert into public.agents (owner_id, slug, name, department_id, home_department_id, role, origin, purpose, jobs, tools)
    values (new.owner_id, private.agent_slug(new.owner_id, 'COO'), 'COO', new.id, new.id, 'coo', 'starter',
            'Runs the company day to day: sets each department''s priorities, checks their work, and opens new departments when they''re needed.',
            array['Run the company day', 'Open new departments', 'Bring you decisions'], array['BrainOS']);
    return null;
  end if;
  v_lead := private.ensure_leadership(new.owner_id);
  insert into public.agents (owner_id, slug, name, department_id, home_department_id, role, heads_department_id, origin,
                             created_by_agent_id, reason, is_new, purpose, jobs, tools)
  values (new.owner_id, private.agent_slug(new.owner_id, v_name), v_name, v_lead, v_lead, 'head', new.id,
          case when new.created_by_agent_id is not null then 'bot' when new.is_core then 'starter' else 'me' end,
          new.created_by_agent_id, new.reason, new.created_by_agent_id is not null,
          'Runs ' || new.name || ' and hires new agents into it.',
          array['Run ' || new.name, 'Create ' || new.name || ' agents'], array['BrainOS']);
  return null;
end;
$$;

create or replace function private.rename_department_head()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.agents a
     set name = 'Head of ' || coalesce(new.short_name, new.name)
   where a.heads_department_id = new.id and a.retired_at is null
     and a.name = 'Head of ' || coalesce(old.short_name, old.name);
  return null;
end;
$$;

-- Removing a department: moved agents go home, its head retires. Refused while agents created in it are still there.
create or replace function private.close_agent_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text := coalesce(current_setting('brainos.agents_internal', true), '');
begin
  if private.owner_is_gone(old.owner_id) then return old; end if;
  perform pg_advisory_xact_lock(hashtextextended('agents:' || old.owner_id, 0));
  if old.is_core then
    raise exception 'Core departments can not be removed' using errcode = 'BO001';
  end if;
  if exists (select 1 from public.agents a
              where a.department_id = old.id and a.home_department_id = old.id and a.retired_at is null) then
    raise exception 'Move or remove the agents that were created in % first', old.name using errcode = 'BO001';
  end if;
  perform set_config('brainos.agents_internal', 'on', true);
  update public.agents a set department_id = a.home_department_id where a.department_id = old.id and a.retired_at is null;
  update public.agents a set retired_at = now() where a.heads_department_id = old.id and a.retired_at is null;
  perform set_config('brainos.agents_internal', v_prev, true);
  return old;
end;
$$;

create trigger validate before insert or update on public.agent_departments
  for each row execute function private.guard_agent_department();
create trigger staff_department after insert on public.agent_departments
  for each row execute function private.staff_agent_department();
create trigger rename_head after update of name, short_name on public.agent_departments
  for each row when (old.name is distinct from new.name or old.short_name is distinct from new.short_name)
  execute function private.rename_department_head();
create trigger close_department before delete on public.agent_departments
  for each row execute function private.close_agent_department();

-- ---------- agents ----------
create or replace function private.guard_agent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept public.agent_departments;
begin
  if tg_op = 'DELETE' then
    if private.owner_is_gone(old.owner_id) then return old; end if;
    raise exception 'Agents are removed by setting retired_at, so their log is kept' using errcode = 'BO001';
  end if;
  if tg_op = 'UPDATE' and private.owner_is_gone(old.owner_id) then return new; end if;
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('agents:' || new.owner_id, 0));
    if new.slug is null then new.slug := private.agent_slug(new.owner_id, new.name); end if;
  end if;

  if cardinality(new.jobs) > 8 or cardinality(new.tools) > 12
     or exists (select 1 from unnest(new.jobs || new.tools) x where x is null or char_length(btrim(x)) not between 1 and 60) then
    raise exception 'Use at most 8 jobs and 12 tools, each 1 to 60 characters' using errcode = 'BO001';
  end if;

  if tg_op = 'UPDATE' then
    if (new.owner_id, new.slug, new.role, new.origin) is distinct from (old.owner_id, old.slug, old.role, old.origin) then
      raise exception 'An agent''s owner, slug, role and origin can not change' using errcode = 'BO001';
    end if;
    -- becomes null only when the department itself is deleted
    if new.heads_department_id is distinct from old.heads_department_id
       and (new.heads_department_id is not null
            or exists (select 1 from public.agent_departments d where d.id = old.heads_department_id)) then
      raise exception 'A head always leads the department it was created with' using errcode = 'BO001';
    end if;
    if old.role <> 'staff' and not private.agents_internal() then
      if new.department_id is distinct from old.department_id then
        raise exception 'The COO and the heads always sit in Leadership' using errcode = 'BO001';
      end if;
      if new.retired_at is distinct from old.retired_at then
        raise exception 'The COO and the heads can not be removed on their own' using errcode = 'BO001';
      end if;
    end if;
    if new.department_id is not distinct from old.department_id
       and not (old.retired_at is not null and new.retired_at is null) then
      return new;
    end if;
  end if;

  if new.retired_at is not null then return new; end if;
  if new.department_id is null then
    if new.role = 'staff' then return new; end if;
    raise exception 'The COO and the heads always sit in Leadership' using errcode = 'BO001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('agents:' || new.owner_id, 0));
  select * into v_dept from public.agent_departments d where d.id = new.department_id and d.owner_id = new.owner_id;
  if v_dept.id is null then
    raise exception 'That department does not exist' using errcode = 'BO001';
  end if;
  if new.home_department_id is null then new.home_department_id := new.department_id; end if;
  if (v_dept.key is not distinct from 'lead') <> (new.role <> 'staff') then
    raise exception 'Leadership holds only the COO and the heads' using errcode = 'BO001';
  end if;
  if new.role = 'head' and (new.heads_department_id is null
       or not exists (select 1 from public.agent_departments d
                       where d.id = new.heads_department_id and d.owner_id = new.owner_id and d.key is distinct from 'lead')) then
    raise exception 'A head needs a department to lead' using errcode = 'BO001';
  end if;
  if (select count(*) from public.agents a
       where a.department_id = new.department_id and a.retired_at is null and a.id <> new.id) >= 10 then
    raise exception '% is full: a department holds ten agents', v_dept.name using errcode = 'BO001';
  end if;
  return new;
end;
$$;

-- Every new agent gets its permissions here, so none can exist without them.
-- Created by the owner: the COO and heads get their role's set, staff read the library and write notes.
-- Created by a bot: library and notes only, and never more than the creator has.
create or replace function private.seed_agent_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text := coalesce(current_setting('brainos.agents_internal', true), '');
  v_full boolean := new.role <> 'staff' and new.created_by_agent_id is null;
  v_read text := case when v_full then 'allow' else 'none' end;
begin
  perform set_config('brainos.agents_internal', 'on', true);
  insert into public.agent_permissions (owner_id, agent_id, permission, label, level, position)
  select new.owner_id, new.id, p.permission, p.label,
         case when new.created_by_agent_id is null or p.level = 'none' then p.level
              when exists (select 1 from public.agent_permissions c
                            where c.agent_id = new.created_by_agent_id and c.permission = p.permission and c.level = 'allow') then p.level
              else 'none' end,
         p.position
    from (values
      ('coo',   'create_departments', 'Create departments and their heads', 'allow', 10),
      ('coo',   'create_agents',      'Create other agents',                'none',  11),
      ('head',  'create_agents',      'Create agents',                      case when v_full then 'own' else 'none' end, 10),
      ('head',  'check_work',         'Check the department''s work',       case when v_full then 'own' else 'none' end, 11),
      ('head',  'final_go_ahead',     'Give the final go-ahead',            case when v_full then 'ask' else 'none' end, 12),
      ('head',  'create_departments', 'Create departments',                 'none',  13),
      ('staff', 'send_messages',      'Send messages to people',            'none',  10),
      ('staff', 'publish',            'Publish to X and LinkedIn',          'none',  11),
      ('any',   'read_calls',         'Read calls and transcripts',         v_read,  50),
      ('any',   'read_library',       'Read the library',                   'allow', 51),
      ('any',   'read_clients',       'Read client records',                v_read,  52),
      ('any',   'write_notes',        'Write notes to BrainOS',    'allow', 53),
      ('any',   'change_clients',     'Change client records',              'none',  54)
    ) p(role, permission, label, level, position)
   where p.role in (new.role, 'any')
     and not (p.role = 'staff' and new.origin = 'starter'); -- install_starter_team adds each role's own set
  perform set_config('brainos.agents_internal', v_prev, true);
  return null;
end;
$$;

create trigger validate before insert or update or delete on public.agents
  for each row execute function private.guard_agent();
create trigger seed_permissions after insert on public.agents
  for each row execute function private.seed_agent_permissions();

-- ---------- permissions: only the owner's session changes them ----------
create or replace function private.guard_agent_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.agents_internal() or auth.uid() = coalesce(new.owner_id, old.owner_id) then
    if tg_op <> 'DELETE' and not exists (select 1 from public.agents a where a.id = new.agent_id and a.owner_id = new.owner_id) then
      raise exception 'That agent does not exist' using errcode = 'BO001';
    end if;
    if tg_op = 'UPDATE' and (new.owner_id, new.agent_id, new.permission) is distinct from (old.owner_id, old.agent_id, old.permission) then
      raise exception 'Only the level of a permission can change' using errcode = 'BO001';
    end if;
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' and private.owner_is_gone(old.owner_id) then return old; end if;
  raise exception 'Only the owner can change permissions' using errcode = 'BO001';
end;
$$;
create trigger validate before insert or update or delete on public.agent_permissions
  for each row execute function private.guard_agent_permission();

-- ---------- runs and actions ----------
create or replace function private.guard_agent_run()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.agents a where a.id = new.agent_id and a.owner_id = new.owner_id) then
    raise exception 'That agent does not exist' using errcode = 'BO001';
  end if;
  return new;
end;
$$;
create trigger validate before insert or update of agent_id, owner_id on public.agent_runs
  for each row execute function private.guard_agent_run();

-- approval changes only through decide_agent_action, called with the owner's session. There is no expiry and no
-- other exception: an item waits until the owner decides. What was logged can not be edited afterwards, so an
-- approved item is always the item the owner saw.
create or replace function private.guard_agent_action()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.approval not in ('not_needed', 'pending') or new.decided_at is not null or new.decision_note is not null
       or new.picked_up_at is not null or new.review not in ('not_needed', 'waiting') then
      raise exception 'New work can not arrive already decided' using errcode = 'BO001';
    end if;
    if not exists (select 1 from public.agents a where a.id = new.agent_id and a.owner_id = new.owner_id)
       or (new.run_id is not null and not exists (select 1 from public.agent_runs r where r.id = new.run_id and r.agent_id = new.agent_id)) then
      raise exception 'That run does not belong to this agent' using errcode = 'BO001';
    end if;
    return new;
  end if;

  if private.owner_is_gone(old.owner_id) then return new; end if;
  if (new.approval, new.decision_note, new.decided_at) is distinct from (old.approval, old.decision_note, old.decided_at)
     and not (coalesce(current_setting('brainos.deciding', true), '') = old.id::text
              and auth.uid() is not null and auth.uid() = old.owner_id
              and old.approval = 'pending' and new.approval in ('approved', 'rejected')) then
    raise exception 'Only the owner can decide an approval' using errcode = 'BO001';
  end if;
  if (new.owner_id, new.agent_id, new.external_id, new.kind, new.permission, new.title, new.body, new.url, new.meta, new.created_at)
     is distinct from
     (old.owner_id, old.agent_id, old.external_id, old.kind, old.permission, old.title, old.body, old.url, old.meta, old.created_at)
     or (new.run_id is distinct from old.run_id and new.run_id is not null) then
    raise exception 'Logged work can not be edited' using errcode = 'BO001';
  end if;
  return new;
end;
$$;
create trigger validate before insert or update on public.agent_actions
  for each row execute function private.guard_agent_action();

-- ---------- links ----------
create or replace function private.guard_agent_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text := case new.entity_type when 'note' then 'notes' when 'call' then 'calls' when 'client' then 'clients'
                    when 'framework' then 'frameworks' when 'offer' then 'offers' when 'project' then 'projects' when 'task' then 'tasks' end;
  v_ok boolean;
begin
  if v_table is not null then
    execute format('select exists (select 1 from public.%I x where x.id = $1 and x.owner_id = $2)', v_table)
      into v_ok using new.entity_id, new.owner_id;
  end if;
  if not coalesce(v_ok, false)
     or not exists (select 1 from public.agent_actions a where a.id = new.action_id and a.owner_id = new.owner_id) then
    raise exception 'There is no % with that id', new.entity_type using errcode = 'BO001';
  end if;
  return new;
end;
$$;
create trigger validate before insert or update on public.agent_links
  for each row execute function private.guard_agent_link();

create or replace function private.drop_agent_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.agent_links l where l.entity_type = tg_argv[0] and l.entity_id = old.id;
  return null;
end;
$$;
do $$
declare r record;
begin
  for r in select * from (values ('notes','note'), ('calls','call'), ('clients','client'), ('frameworks','framework'),
                                 ('offers','offer'), ('projects','project'), ('tasks','task')) v(tab, kind) loop
    execute format('create trigger drop_agent_links after delete on public.%I for each row execute function private.drop_agent_links(%L)', r.tab, r.kind);
  end loop;
end;
$$;

-- ---------- keys ----------
create or replace function private.guard_agent_key()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.agent_id is not null and not exists (select 1 from public.agents a where a.id = new.agent_id and a.owner_id = new.owner_id) then
    raise exception 'That agent does not exist' using errcode = 'BO001';
  end if;
  if tg_op = 'UPDATE' then
    if (new.owner_id, new.key_hash, new.key_hint) is distinct from (old.owner_id, old.key_hash, old.key_hint) then
      raise exception 'A key can not be changed; make a new one' using errcode = 'BO001';
    end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
      raise exception 'A revoked key stays revoked; make a new one' using errcode = 'BO001';
    end if;
  end if;
  return new;
end;
$$;
create trigger validate before insert or update on public.agent_keys
  for each row execute function private.guard_agent_key();

-- ---------- secret redaction, same function as notes, sources and chunks ----------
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
  elsif tg_table_name = 'agent_runs' then
    select * into res from private.redact_secrets(new.summary); new.summary := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.error);   new.error   := res.redacted; total := total + res.hits;
  elsif tg_table_name = 'agent_actions' then
    select * into res from private.redact_secrets(new.title);       new.title       := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.body);        new.body        := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.url);         new.url         := res.redacted; total := total + res.hits;
    select * into res from private.redact_secrets(new.review_note); new.review_note := res.redacted; total := total + res.hits;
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
create trigger zz_redact_secrets before insert or update of summary, error on public.agent_runs
  for each row execute function private.redact_row_secrets();
create trigger zz_redact_secrets before insert or update of title, body, url, review_note on public.agent_actions
  for each row execute function private.redact_row_secrets();

do $$
declare f text;
begin
  foreach f in array array[
    'agents_internal()', 'owner_is_gone(uuid)', 'agent_slug(uuid, text)', 'guard_agent_department()', 'ensure_leadership(uuid)',
    'staff_agent_department()', 'rename_department_head()', 'close_agent_department()', 'guard_agent()', 'seed_agent_permissions()',
    'guard_agent_permission()', 'guard_agent_run()', 'guard_agent_action()', 'guard_agent_link()', 'drop_agent_links()',
    'guard_agent_key()', 'redact_row_secrets()'] loop
    execute 'revoke all on function private.' || f || ' from public, anon, authenticated';
  end loop;
end;
$$;
