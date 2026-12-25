-- Agents page (2026-12-25), part 3 of 4: functions.
-- For the owner: decide_agent_action. For both: create_department, create_agent (rules differ, see below).
-- For the Edge Functions only (service_role): bot_* and wake_hook_*. Every bot_* call names the agent by slug.
-- All bots on one Grok account share one key, so a slug is what the bot says it is, not proof. That is why
-- nothing here approves, deletes, publishes or raises a permission.

-- ---------- the owner's decision ----------
create or replace function public.decide_agent_action(p_action_id uuid, p_decision text, p_note text default null)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_done boolean;
begin
  if auth.uid() is null then
    raise exception 'Only the owner can decide an approval' using errcode = 'BO001';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'The decision must be approved or rejected' using errcode = 'BO001';
  end if;
  perform set_config('brainos.deciding', p_action_id::text, true);
  update public.agent_actions
     set approval = p_decision, decision_note = nullif(btrim(p_note), ''), decided_at = now(), picked_up_at = null
   where id = p_action_id and owner_id = auth.uid() and approval = 'pending';
  v_done := found;
  perform set_config('brainos.deciding', '', true);
  return v_done;
end;
$$;

-- ---------- creating departments and agents ----------
-- p_by null = the owner, signed in. p_by set = a bot, only through agents-mcp (service_role).
create or replace function public.create_department(
  p_name text, p_about text default '', p_color text default null, p_short_name text default null,
  p_move uuid[] default '{}', p_by uuid default null, p_reason text default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_by public.agents;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id uuid;
begin
  if (v_owner is null) = (p_by is null) then
    raise exception 'Not allowed' using errcode = 'BO001';
  end if;
  if p_by is not null then
    select * into v_by from public.agents a where a.id = p_by and a.retired_at is null and a.state = 'connected';
    if v_by.id is null or v_by.role <> 'coo'
       or not exists (select 1 from public.agent_permissions p
                       where p.agent_id = p_by and p.permission = 'create_departments' and p.level = 'allow') then
      raise exception 'Only the COO can create departments' using errcode = 'BO001';
    end if;
    if nullif(btrim(p_reason), '') is null then
      raise exception 'Say why the department is needed' using errcode = 'BO001';
    end if;
    v_owner := v_by.owner_id;
  end if;
  if char_length(v_name) not between 1 and 20 then
    raise exception 'A department name has 1 to 20 characters' using errcode = 'BO001';
  end if;
  if char_length(coalesce(p_about, '')) > 70 then
    raise exception 'Describe the department in at most 70 characters' using errcode = 'BO001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('agents:' || v_owner, 0));
  if p_by is not null and (select count(*) from public.agent_departments d
                            where d.created_by_agent_id = p_by and d.created_at > now() - interval '1 day') >= 3 then
    raise exception 'You already created 3 departments in the last 24 hours. Ask your owner.' using errcode = 'BO001';
  end if;
  if exists (select 1 from public.agent_departments d where d.owner_id = v_owner and lower(d.name) = lower(v_name)) then
    raise exception 'There is already a department called %', v_name using errcode = 'BO001';
  end if;

  insert into public.agent_departments (owner_id, name, short_name, about, color, created_by_agent_id, reason)
  values (v_owner, v_name, nullif(btrim(p_short_name), ''), btrim(coalesce(p_about, '')),
          coalesce(p_color, (select c from unnest(array['#4fe3d0', '#f4e06d', '#ff8a5c', '#6fa0ff', '#b7f07a', '#ff9fc4']) with ordinality x(c, i)
                              where not exists (select 1 from public.agent_departments d where d.owner_id = v_owner and lower(d.color) = c)
                              order by i limit 1), '#4fe3d0'),
          p_by, case when p_by is not null then left(btrim(p_reason), 300) end)
  returning id into v_id;

  if p_by is null and cardinality(p_move) > 0 then
    update public.agents a set department_id = v_id
     where a.id = any (p_move) and a.owner_id = v_owner and a.role = 'staff' and a.retired_at is null;
  end if;
  return v_id;
end;
$$;

create or replace function public.create_agent(
  p_name text, p_purpose text, p_department uuid default null, p_jobs text[] default '{}', p_tools text[] default '{}',
  p_cadence text default 'Daily', p_by uuid default null, p_reason text default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_by public.agents;
  v_dept uuid := p_department;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id uuid;
begin
  if (v_owner is null) = (p_by is null) then
    raise exception 'Not allowed' using errcode = 'BO001';
  end if;
  if p_by is not null then
    select * into v_by from public.agents a where a.id = p_by and a.retired_at is null and a.state = 'connected';
    if v_by.id is null or v_by.role <> 'head'
       or not exists (select 1 from public.agent_permissions p
                       where p.agent_id = p_by and p.permission = 'create_agents' and p.level in ('own', 'allow')) then
      raise exception 'Only a head can create agents, in the department it leads' using errcode = 'BO001';
    end if;
    if nullif(btrim(p_reason), '') is null then
      raise exception 'Say why the agent is needed' using errcode = 'BO001';
    end if;
    v_owner := v_by.owner_id;
    v_dept := v_by.heads_department_id;
  end if;
  if v_dept is null then
    raise exception 'Choose a department' using errcode = 'BO001';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'An agent name has 1 to 60 characters' using errcode = 'BO001';
  end if;
  if char_length(coalesce(p_purpose, '')) > 400 then
    raise exception 'Describe the agent in at most 400 characters' using errcode = 'BO001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('agents:' || v_owner, 0));
  if p_by is not null and (select count(*) from public.agents a
                            where a.created_by_agent_id = p_by and a.created_at > now() - interval '1 day') >= 3 then
    raise exception 'You already created 3 agents in the last 24 hours. Ask your owner.' using errcode = 'BO001';
  end if;
  if exists (select 1 from public.agents a where a.owner_id = v_owner and a.retired_at is null and lower(a.name) = lower(v_name)) then
    raise exception 'There is already an agent called %', v_name using errcode = 'BO001';
  end if;

  insert into public.agents (owner_id, name, department_id, home_department_id, origin, created_by_agent_id, reason, is_new,
                             purpose, jobs, tools, cadence)
  values (v_owner, v_name, v_dept, v_dept, case when p_by is null then 'me' else 'bot' end, p_by,
          case when p_by is not null then left(btrim(p_reason), 300) end, p_by is not null,
          btrim(coalesce(p_purpose, '')), coalesce(p_jobs, '{}'), coalesce(p_tools, '{}'), coalesce(nullif(btrim(p_cadence), ''), 'Daily'))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------- bots: key ----------
-- Null for an unknown or revoked key. At most 120 calls a minute per key; the used-at times move once a minute.
create or replace function public.bot_authenticate(p_key_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.agent_keys;
  v_calls int;
begin
  select * into k from public.agent_keys x where x.key_hash = p_key_hash and x.revoked_at is null;
  if k.id is null then return null; end if;
  insert into private.agent_key_usage as u (key_id, window_start, calls) values (k.id, now(), 1)
  on conflict (key_id) do update
    set calls        = case when u.window_start < now() - interval '1 minute' then 1 else u.calls + 1 end,
        window_start = case when u.window_start < now() - interval '1 minute' then now() else u.window_start end
  returning calls into v_calls;
  if k.last_used_at is null or k.last_used_at < now() - interval '1 minute' then
    update public.agent_keys set first_used_at = coalesce(first_used_at, now()), last_used_at = now() where id = k.id;
  end if;
  return jsonb_build_object('key_id', k.id, 'owner_id', k.owner_id, 'agent_id', k.agent_id, 'limited', v_calls > 120);
end;
$$;

-- ---------- bots: who is calling ----------
create or replace function public.bot_profile(p_agent uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'agent', a.slug, 'name', a.name, 'role', a.role, 'state', a.state,
    'department', d.name,
    'reports_to', case a.role when 'coo' then 'your owner' when 'head' then 'the COO'
                    else coalesce((select h.name from public.agents h where h.heads_department_id = a.department_id and h.retired_at is null),
                                  'your owner') end,
    'leads', (select l.name from public.agent_departments l where l.id = a.heads_department_id),
    'purpose', a.purpose, 'jobs', to_jsonb(a.jobs), 'cadence', a.cadence,
    'permissions', coalesce((select jsonb_agg(jsonb_build_object('permission', p.permission, 'means', p.label, 'level', p.level)
                                              order by p.position, p.permission)
                               from public.agent_permissions p where p.agent_id = a.id), '[]'::jsonb))
    from public.agents a left join public.agent_departments d on d.id = a.department_id
   where a.id = p_agent
$$;

-- Finds the calling agent, checks it may work and marks it seen (at most one write a minute).
create or replace function public.bot_open(p_owner uuid, p_agent text, p_key_agent uuid default null, p_chat text default null)
returns public.agents
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents;
begin
  select * into a from public.agents x where x.owner_id = p_owner and x.slug = lower(btrim(p_agent));
  if a.id is null then
    raise exception 'There is no agent "%". Call connect_agent first.', left(p_agent, 60) using errcode = 'BO001';
  elsif p_key_agent is not null and p_key_agent <> a.id then
    raise exception 'This key belongs to another agent' using errcode = 'BO001';
  elsif a.retired_at is not null then
    raise exception 'Your owner removed this agent. Stop and tell them in this chat.' using errcode = 'BO001';
  elsif a.state = 'paused' then
    raise exception 'Your owner paused this agent. Stop and tell them in this chat.' using errcode = 'BO001';
  elsif a.state = 'planned' then
    raise exception 'Call connect_agent first, with agent "%"', a.slug using errcode = 'BO001';
  end if;
  if a.last_seen_at is null or a.last_seen_at < now() - interval '1 minute'
     or (p_chat is not null and a.grok_conversation_id is distinct from p_chat
         and (a.grok_conversation_id is null or a.other_chat_at is null or a.other_chat_at < now() - interval '1 minute')) then
    update public.agents x
       set last_seen_at = now(),
           grok_conversation_id = coalesce(x.grok_conversation_id, left(p_chat, 200)),
           other_chat_at = case when p_chat is not null and x.grok_conversation_id <> left(p_chat, 200) then now() else x.other_chat_at end
     where x.id = a.id
    returning * into a;
  end if;
  return a;
end;
$$;

create or replace function public.bot_connect(
  p_owner uuid, p_agent text, p_name text, p_purpose text default null, p_department text default null,
  p_jobs text[] default '{}', p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_key text := lower(regexp_replace(v_name, '\s+', '', 'g'));
  v_ids uuid[];
  v_dept uuid;
  v_created boolean := false;
begin
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Send your name, 1 to 60 characters' using errcode = 'BO001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('agents:' || p_owner, 0));

  if p_key_agent is not null then
    select * into a from public.agents x where x.id = p_key_agent and x.owner_id = p_owner;
    if nullif(btrim(p_agent), '') is not null and lower(btrim(p_agent)) is distinct from a.slug then
      raise exception 'This key belongs to another agent' using errcode = 'BO001';
    end if;
  elsif nullif(btrim(p_agent), '') is not null then
    select * into a from public.agents x where x.owner_id = p_owner and x.slug = lower(btrim(p_agent));
  end if;

  if a.id is null then
    select array_agg(x.id) into v_ids from public.agents x
     where x.owner_id = p_owner and x.retired_at is null and lower(regexp_replace(x.name, '\s+', '', 'g')) = v_key;
    if cardinality(v_ids) > 1 then
      raise exception 'Several agents are called %. Ask your owner for your exact "agent" value and call connect_agent again with it.', v_name using errcode = 'BO001';
    elsif cardinality(v_ids) = 1 then
      select * into a from public.agents x where x.id = v_ids[1];
      if a.role <> 'staff' then
        raise exception 'The COO and the heads connect with their "agent" value. Ask your owner for the first message of %.', a.name using errcode = 'BO001';
      end if;
    elsif exists (select 1 from public.agents x where x.owner_id = p_owner and x.retired_at is not null and x.origin = 'connected'
                     and lower(regexp_replace(x.name, '\s+', '', 'g')) = v_key) then
      raise exception 'Your owner removed this agent. Stop and tell them in this chat.' using errcode = 'BO001';
    end if;
  end if;

  if a.id is null then
    if (select count(*) from public.agents x where x.owner_id = p_owner and x.origin = 'connected'
          and x.created_at > now() - interval '1 day') >= 10 then
      raise exception 'Ten new bots already connected in the last 24 hours. Ask your owner to add you, or try again tomorrow.' using errcode = 'BO001';
    end if;
    select d.id into v_dept from public.agent_departments d
     where d.owner_id = p_owner and d.key is distinct from 'lead'
       and lower(btrim(p_department)) in (lower(d.name), lower(d.short_name))
     order by lower(d.name) = lower(btrim(p_department)) desc limit 1;
    insert into public.agents (owner_id, name, department_id, home_department_id, origin, is_new, purpose, jobs,
                               state, first_connected_at, last_seen_at, grok_conversation_id)
    values (p_owner, v_name, v_dept, v_dept, 'connected', true, left(btrim(coalesce(p_purpose, '')), 400), coalesce(p_jobs, '{}'),
            'connected', now(), now(), left(p_chat, 200))
    returning * into a;
    v_created := true;
  elsif a.state = 'planned' and a.retired_at is null then
    update public.agents x
       set state = 'connected', first_connected_at = coalesce(x.first_connected_at, now()), last_seen_at = now(),
           grok_conversation_id = coalesce(x.grok_conversation_id, left(p_chat, 200))
     where x.id = a.id returning * into a;
  else
    a := public.bot_open(p_owner, a.slug, p_key_agent, p_chat);
  end if;

  return public.bot_profile(a.id) || jsonb_build_object('new_arrival', v_created and a.department_id is null);
end;
$$;

-- ---------- bots: decisions, runs, actions ----------
create or replace function public.bot_decisions(p_agent uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('action_id', x.id, 'external_id', x.external_id, 'kind', x.kind, 'title', x.title,
                                     'decision', x.approval, 'owner_note', x.decision_note, 'decided_at', x.decided_at) order by x.decided_at)
                             from (select * from public.agent_actions where agent_id = p_agent and approval in ('approved', 'rejected')
                                      and picked_up_at is null order by decided_at limit 30) x), '[]'::jsonb),
    'changes_requested', coalesce((select jsonb_agg(jsonb_build_object('action_id', x.id, 'title', x.title, 'head_note', x.review_note)
                                     order by x.reviewed_at)
                             from (select * from public.agent_actions where agent_id = p_agent and approval = 'pending'
                                      and review = 'changes' and picked_up_at is null order by reviewed_at limit 30) x), '[]'::jsonb),
    'still_waiting', (select count(*) from public.agent_actions where agent_id = p_agent and approval = 'pending'))
$$;

create or replace function public.bot_check_in(p_owner uuid, p_agent text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  return public.bot_profile(a.id) || public.bot_decisions(a.id)
    || case when a.role = 'head' then jsonb_build_object('reviews_waiting',
         (select count(*) from public.agent_actions x join public.agents w on w.id = x.agent_id
           where w.department_id = a.heads_department_id and x.review = 'waiting' and x.approval = 'pending')) else '{}'::jsonb end;
end;
$$;

create or replace function public.bot_get_decisions(p_owner uuid, p_agent text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  return public.bot_decisions(a.id);
end;
$$;

create or replace function public.bot_mark_picked_up(
  p_owner uuid, p_agent text, p_action uuid, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  update public.agent_actions x set picked_up_at = coalesce(x.picked_up_at, now())
   where x.id = p_action and x.agent_id = a.id
     and (x.approval in ('approved', 'rejected') or (x.approval = 'pending' and x.review = 'changes'));
  if not found then
    raise exception 'There is no decision of yours with that action_id' using errcode = 'BO001';
  end if;
  return jsonb_build_object('picked_up', true);
end;
$$;

create or replace function public.bot_start_run(
  p_owner uuid, p_agent text, p_external_id text, p_trigger text default 'chat', p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  r public.agent_runs;
begin
  insert into public.agent_runs (owner_id, agent_id, external_id, trigger) values (p_owner, a.id, p_external_id, p_trigger)
  on conflict (agent_id, external_id) do nothing returning * into r;
  if r.id is null then
    select * into r from public.agent_runs x where x.agent_id = a.id and x.external_id = p_external_id;
  else
    update public.agents x set last_run_at = r.started_at where x.id = a.id;
  end if;
  return jsonb_build_object('run_id', r.id, 'status', r.status);
end;
$$;

create or replace function public.bot_finish_run(
  p_owner uuid, p_agent text, p_run uuid, p_status text, p_summary text default null, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  r public.agent_runs;
begin
  if p_status is null or p_status not in ('done', 'failed') then
    raise exception 'status must be done or failed' using errcode = 'BO001';
  end if;
  update public.agent_runs x
     set status = p_status, finished_at = now(),
         summary = case when p_status = 'done' then p_summary else x.summary end,
         error   = case when p_status = 'failed' then p_summary end
   where x.id = p_run and x.agent_id = a.id and x.status = 'running' returning * into r;
  if r.id is null then
    select * into r from public.agent_runs x where x.id = p_run and x.agent_id = a.id;
    if r.id is null then
      raise exception 'There is no run of yours with that run_id' using errcode = 'BO001';
    end if;
  end if;
  return jsonb_build_object('run_id', r.id, 'status', r.status);
end;
$$;

-- approval and review follow from the agent's permission, never from what the bot sends.
-- post always needs "publish" and clip always needs "choose_clips"; other work names the permission it depends on.
create or replace function public.bot_log_action(
  p_owner uuid, p_agent text, p_run uuid, p_external_id text, p_kind text, p_title text, p_body text default null, p_url text default null,
  p_links jsonb default '[]'::jsonb, p_permission text default null, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v_perm text := case p_kind when 'post' then 'publish' when 'clip' then 'choose_clips' else nullif(btrim(p_permission), '') end;
  v_level text := 'allow';
  v_head boolean;
  x public.agent_actions;
  l jsonb;
begin
  select * into x from public.agent_actions e where e.agent_id = a.id and e.external_id = p_external_id;
  if x.id is null then
    if p_run is not null and not exists (select 1 from public.agent_runs r where r.id = p_run and r.agent_id = a.id) then
      raise exception 'There is no run of yours with that run_id' using errcode = 'BO001';
    end if;
    if v_perm is not null then
      select p.level into v_level from public.agent_permissions p where p.agent_id = a.id and p.permission = v_perm;
      if v_level is null or v_level = 'none' then
        raise exception 'You have no access to "%". Log it as a draft, or ask your owner.', v_perm using errcode = 'BO001';
      end if;
    end if;
    v_head := v_level = 'head' and exists (select 1 from public.agents h where h.heads_department_id = a.department_id and h.retired_at is null);
    insert into public.agent_actions (owner_id, agent_id, run_id, external_id, kind, permission, title, body, url, approval, review)
    values (p_owner, a.id, p_run, p_external_id, p_kind, v_perm, p_title, p_body, p_url,
            case when v_level in ('head', 'ask') then 'pending' else 'not_needed' end,
            case when v_head then 'waiting' else 'not_needed' end)
    on conflict (agent_id, external_id) do nothing
    returning * into x;
    if x.id is null then
      select * into x from public.agent_actions e where e.agent_id = a.id and e.external_id = p_external_id;
    else
      for l in select value from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) limit 20 loop
        insert into public.agent_links (owner_id, action_id, entity_type, entity_id, direction)
        values (p_owner, x.id, l ->> 'type', (l ->> 'id')::uuid, coalesce(l ->> 'direction', 'read'))
        on conflict do nothing;
      end loop;
    end if;
  end if;
  return jsonb_build_object('action_id', x.id, 'approval', x.approval, 'review', x.review, 'decision_note', x.decision_note);
end;
$$;

-- ---------- bots: reviews by the head ----------
create or replace function public.bot_get_reviews(p_owner uuid, p_agent text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  if a.role <> 'head' or not exists (select 1 from public.agent_permissions p
       where p.agent_id = a.id and p.permission = 'check_work' and p.level in ('own', 'allow')) then
    raise exception 'Only a head can check work, in the department it leads' using errcode = 'BO001';
  end if;
  return jsonb_build_object('reviews', coalesce((
    select jsonb_agg(jsonb_build_object('action_id', r.id, 'agent', r.slug, 'name', r.name, 'kind', r.kind, 'title', r.title,
                       'body', left(r.body, 4000), 'url', r.url, 'logged_at', r.created_at) order by r.created_at)
      from (select x.*, w.slug, w.name from public.agent_actions x join public.agents w on w.id = x.agent_id
             where x.owner_id = p_owner and w.department_id = a.heads_department_id and x.approval = 'pending' and x.review = 'waiting'
             order by x.created_at limit 20) r), '[]'::jsonb));
end;
$$;

create or replace function public.bot_review_action(
  p_owner uuid, p_agent text, p_action uuid, p_verdict text, p_note text default null, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  if a.role <> 'head' or not exists (select 1 from public.agent_permissions p
       where p.agent_id = a.id and p.permission = 'check_work' and p.level in ('own', 'allow')) then
    raise exception 'Only a head can check work, in the department it leads' using errcode = 'BO001';
  end if;
  if p_verdict is null or p_verdict not in ('ready', 'changes') then
    raise exception 'verdict must be ready or changes' using errcode = 'BO001';
  end if;
  update public.agent_actions x
     set review = p_verdict, review_note = nullif(btrim(p_note), ''), reviewed_at = now(), picked_up_at = null
   where x.id = p_action and x.owner_id = p_owner and x.approval = 'pending' and x.review <> 'not_needed'
     and exists (select 1 from public.agents w where w.id = x.agent_id and w.department_id = a.heads_department_id);
  if not found then
    raise exception 'There is nothing to check with that action_id in your department' using errcode = 'BO001';
  end if;
  return jsonb_build_object('review', p_verdict, 'approval', 'pending', 'next', 'Your owner makes the final decision.');
end;
$$;

-- ---------- bots: team ----------
create or replace function public.bot_list_team(p_owner uuid, p_agent text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
begin
  if a.role = 'staff' then
    raise exception 'Only the COO and the heads can list the team' using errcode = 'BO001';
  end if;
  return jsonb_build_object('departments', coalesce((
    select jsonb_agg(jsonb_build_object('name', d.name, 'about', d.about, 'agents', coalesce((
             select jsonb_agg(jsonb_build_object('agent', w.slug, 'name', w.name, 'role', w.role, 'state', w.state, 'purpose', w.purpose,
                                                 'jobs', to_jsonb(w.jobs), 'last_seen_at', w.last_seen_at) order by w.position)
               from public.agents w where w.department_id = d.id and w.retired_at is null), '[]'::jsonb)) order by d.position)
      from public.agent_departments d where d.owner_id = p_owner), '[]'::jsonb));
end;
$$;

create or replace function public.bot_create_department(
  p_owner uuid, p_agent text, p_name text, p_about text, p_reason text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v_id uuid := public.create_department(p_name, p_about, p_by => a.id, p_reason => p_reason);
begin
  return (select jsonb_build_object('department', d.name, 'head', public.bot_profile(h.id))
            from public.agent_departments d join public.agents h on h.heads_department_id = d.id and h.retired_at is null where d.id = v_id);
end;
$$;

create or replace function public.bot_create_agent(
  p_owner uuid, p_agent text, p_name text, p_purpose text, p_jobs text[], p_reason text, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v_id uuid := public.create_agent(p_name, p_purpose, p_jobs => p_jobs, p_by => a.id, p_reason => p_reason);
begin
  return public.bot_profile(v_id);
end;
$$;

-- ---------- bots: reading ----------
-- calls and meeting notes, documents and everything else: read_calls. Frameworks and offers: read_library.
-- An agent can always read the notes it wrote itself.
create or replace function public.bot_readable_notes(p_agent uuid, p_notes uuid[])
returns setof uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id
    from public.notes n
    join public.agents a on a.id = p_agent and a.owner_id = n.owner_id
    left join public.sources s on s.id = n.source_id
   where n.id = any (p_notes)
     and (exists (select 1 from public.agent_permissions p
                   where p.agent_id = p_agent and p.level = 'allow'
                     and p.permission = case when s.type in ('framework', 'offer') then 'read_library' else 'read_calls' end)
          or exists (select 1 from public.agent_links l join public.agent_actions x on x.id = l.action_id
                      where x.agent_id = p_agent and l.entity_type = 'note' and l.entity_id = n.id and l.direction = 'wrote'
                        and x.kind = 'note' and x.external_id like 'note:%'))
$$;

create or replace function public.bot_get_note(
  p_owner uuid, p_agent text, p_note uuid, p_from int default 0, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v jsonb;
begin
  select jsonb_build_object('note_id', n.id, 'title', n.title, 'date', n.note_date, 'type', coalesce(s.type, 'other'), 'url', s.url,
                            'client', c.name, 'client_id', n.client_id, 'summary', n.summary,
                            'text', substr(n.body, greatest(coalesce(p_from, 0), 0) + 1, 12000), 'length', char_length(n.body))
    into v
    from public.notes n left join public.sources s on s.id = n.source_id left join public.clients c on c.id = n.client_id
   where n.owner_id = p_owner and n.id in (select public.bot_readable_notes(a.id, array[p_note]));
  if v is null then
    raise exception 'There is no note with that id that you may read' using errcode = 'BO001';
  end if;
  return v;
end;
$$;

create or replace function public.bot_get_client(p_owner uuid, p_agent text, p_client uuid, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v jsonb;
begin
  if not exists (select 1 from public.agent_permissions p where p.agent_id = a.id and p.permission = 'read_clients' and p.level = 'allow') then
    raise exception 'You have no access to client records' using errcode = 'BO001';
  end if;
  select jsonb_build_object('client_id', c.id, 'name', c.name, 'company', c.company, 'status', c.status, 'industry', c.industry,
                            'notes', left(c.notes, 4000))
    into v from public.clients c where c.id = p_client and c.owner_id = p_owner;
  if v is null then
    raise exception 'There is no client with that id' using errcode = 'BO001';
  end if;
  return v;
end;
$$;

-- Checks the caller and turns an optional client (id or exact name) into an id, for search_brain and save_note.
create or replace function public.bot_scope(
  p_owner uuid, p_agent text, p_client text default null, p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v_ids uuid[];
begin
  if nullif(btrim(p_client), '') is not null then
    select array_agg(c.id) into v_ids from public.clients c
     where c.owner_id = p_owner and lower(btrim(p_client)) in (c.id::text, lower(btrim(c.name)), lower(btrim(c.company)));
    if v_ids is null then
      raise exception 'There is no client called "%". Leave client out, or ask your owner.', left(p_client, 80) using errcode = 'BO001';
    elsif cardinality(v_ids) > 1 then
      raise exception 'Several clients match "%". Use the client id.', left(p_client, 80) using errcode = 'BO001';
    end if;
  end if;
  return jsonb_build_object('agent_id', a.id, 'client_id', v_ids[1]);
end;
$$;

-- ---------- bots: saving a note ----------
-- Records the note first and says whether it may be saved now. The external id holds the hash of the text, so an
-- approved note can only be saved exactly as the owner saw it, and a retry never makes a second record.
create or replace function public.bot_note_begin(
  p_owner uuid, p_agent text, p_hash text, p_title text, p_content text, p_client uuid default null,
  p_key_agent uuid default null, p_chat text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  a public.agents := public.bot_open(p_owner, p_agent, p_key_agent, p_chat);
  v_level text;
  v jsonb;
begin
  select p.level into v_level from public.agent_permissions p where p.agent_id = a.id and p.permission = 'write_notes';
  if coalesce(v_level, 'none') = 'none' then
    raise exception 'You have no access to write notes' using errcode = 'BO001';
  end if;
  v := public.bot_log_action(p_owner, p_agent, null, 'note:' || p_hash, 'note', p_title,
         case when v_level in ('head', 'ask') then p_content end, null,
         case when p_client is null then '[]'::jsonb
              else jsonb_build_array(jsonb_build_object('type', 'client', 'id', p_client, 'direction', 'read')) end,
         'write_notes', p_key_agent, p_chat);
  return v || jsonb_build_object('save', v ->> 'approval' in ('not_needed', 'approved'));
end;
$$;

create or replace function public.bot_note_saved(p_owner uuid, p_action uuid, p_note uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.agent_links (owner_id, action_id, entity_type, entity_id, direction)
  values (p_owner, p_action, 'note', p_note, 'wrote')
  on conflict do nothing
$$;

-- ---------- wake-up addresses (agents-wake) ----------
create or replace function public.wake_hook_save(p_owner uuid, p_agent uuid, p_url text, p_key text, p_host text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret uuid;
begin
  if not exists (select 1 from public.agents a where a.id = p_agent and a.owner_id = p_owner and a.retired_at is null) then
    raise exception 'That agent does not exist' using errcode = 'BO001';
  end if;
  delete from public.agent_wake_hooks h where h.agent_id = p_agent;
  v_secret := vault.create_secret(jsonb_build_object('url', p_url, 'key', p_key)::text, 'agent_wake_' || p_agent, 'Grok webhook of one agent');
  insert into public.agent_wake_hooks (owner_id, agent_id, vault_secret_id, url_host) values (p_owner, p_agent, v_secret, p_host);
end;
$$;

create or replace function public.wake_hook_read(p_owner uuid, p_agent uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.decrypted_secret::jsonb from public.agent_wake_hooks h join vault.decrypted_secrets s on s.id = h.vault_secret_id
   where h.agent_id = p_agent and h.owner_id = p_owner
$$;

create or replace function private.drop_wake_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets s where s.id = old.vault_secret_id and s.name = 'agent_wake_' || old.agent_id;
  return null;
end;
$$;
revoke all on function private.drop_wake_secret() from public, anon, authenticated;
create trigger drop_secret after delete on public.agent_wake_hooks
  for each row execute function private.drop_wake_secret();

-- ---------- who may call what ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and (p.proname like 'bot\_%' or p.proname like 'wake\_hook\_%'
                   or p.proname in ('decide_agent_action', 'create_department', 'create_agent')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
revoke all on function public.decide_agent_action(uuid, text, text) from service_role;
grant execute on function public.decide_agent_action(uuid, text, text) to authenticated;
grant execute on function public.create_department(text, text, text, text, uuid[], uuid, text) to authenticated;
grant execute on function public.create_agent(text, text, uuid, text[], text[], text, uuid, text) to authenticated;
