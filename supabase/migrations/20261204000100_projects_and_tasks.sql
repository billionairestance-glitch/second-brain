-- Projects and tasks (2026-12-04)
-- tasks = my to-dos: manual ones, plus one per action item that is mine (v_open_action_items.is_mine).
-- Items owned by other people stay only in calls.action_items.
-- Sync is a trigger on calls, so every writer (auto-tag, Fathom ingest, set_action_item_done) is covered.
-- The trigger never overwrites a task's status or position; it only moves a task to done / back to todo when
-- the source item's done flag disagrees with it.

create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (btrim(name) <> ''),
  client_id   uuid references public.clients(id) on delete set null,
  status      text not null default 'active' check (status in ('active', 'paused', 'done')),
  start_date  date,
  end_date    date,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.projects is 'Client projects; tasks can be assigned to one.';

create table public.tasks (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title          text not null check (btrim(title) <> ''),
  description    text,
  status         text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  due_date       date,
  client_id      uuid references public.clients(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,
  position       double precision not null default extract(epoch from now()),
  source         text not null default 'manual' check (source in ('manual', 'call')),
  call_id        uuid references public.calls(id) on delete set null,
  action_item_id text,
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (call_id, action_item_id)
);
comment on table public.tasks is 'My tasks (board / calendar). source=call rows mirror my action items in calls.';

create index projects_owner_id_idx on public.projects (owner_id);
create index projects_client_id_idx on public.projects (client_id);
create index tasks_owner_id_idx on public.tasks (owner_id);
create index tasks_client_id_idx on public.tasks (client_id);
create index tasks_project_id_idx on public.tasks (project_id);
create index tasks_status_position_idx on public.tasks (status, position);
create index tasks_due_date_idx on public.tasks (due_date) where due_date is not null;

do $$
declare t text;
begin
  foreach t in array array['projects', 'tasks'] loop
    execute format('create trigger set_owner_id before insert on public.%I for each row execute function private.set_owner_id()', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', t || '_owner_all', t);
    execute format('create policy %I on public.%I for all to service_role using (true) with check (true)', t || '_service_role_all', t);
  end loop;
end;
$$;

-- calls -> tasks (my items only)
create or replace function private.sync_tasks_from_call()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a jsonb;
  v_done boolean;
  v_title text;
begin
  select n.title into v_title from public.notes n where n.id = new.note_id;
  for a in select value from jsonb_array_elements(coalesce(new.action_items, '[]'::jsonb)) loop
    continue when nullif(a->>'id', '') is null or nullif(btrim(a->>'text'), '') is null;
    continue when public.action_owner_scope(a->>'owner', new.attendees) <> 'mine';
    v_done := coalesce((a->>'done')::boolean, false);
    insert into public.tasks as t (owner_id, title, description, status, due_date, client_id, source, call_id,
                                   action_item_id, completed_at)
    values (new.owner_id, a->>'text', 'From: ' || coalesce(v_title, 'a call'),
            case when v_done then 'done' else 'todo' end, public.try_date(a->>'due'), new.client_id, 'call',
            new.id, a->>'id', case when v_done then now() end)
    on conflict (call_id, action_item_id) do update
      set status       = case when v_done and t.status <> 'done' then 'done'
                              when not v_done and t.status = 'done' then 'todo'
                              else t.status end,
          completed_at = case when v_done then coalesce(t.completed_at, now()) else null end,
          due_date     = coalesce(t.due_date, excluded.due_date),
          client_id    = coalesce(t.client_id, excluded.client_id)
      where (v_done and t.status <> 'done') or (not v_done and t.status = 'done')
         or (t.due_date is null and excluded.due_date is not null)
         or (t.client_id is null and excluded.client_id is not null);
  end loop;
  return new;
end;
$$;
revoke all on function private.sync_tasks_from_call() from public, anon, authenticated;

create trigger sync_tasks after insert or update of action_items, attendees, client_id on public.calls
  for each row execute function private.sync_tasks_from_call();

-- Backfill: one task per open action item that is mine.
insert into public.tasks (owner_id, title, description, status, due_date, client_id, source, call_id, action_item_id)
select k.owner_id, o.text, 'From: ' || coalesce(o.note_title, 'a call'), 'todo', o.due_date, o.client_id, 'call',
       o.call_id, o.action_item_id
  from public.v_open_action_items o
  join public.calls k on k.id = o.call_id
 where o.is_mine
on conflict (call_id, action_item_id) do nothing;

-- Board / list / calendar status changes. Also marks the source action item done (or reopens it).
create or replace function public.set_task_status(p_task_id uuid, p_status text, p_position double precision default null)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_prev text;
  v_call uuid;
  v_item text;
begin
  if p_status not in ('todo', 'in_progress', 'done') then
    raise exception 'status must be todo, in_progress or done';
  end if;
  select status, call_id, action_item_id into v_prev, v_call, v_item from public.tasks where id = p_task_id;
  if not found then return false; end if;

  update public.tasks
     set status = p_status,
         position = coalesce(p_position, position),
         completed_at = case when p_status = 'done' then coalesce(completed_at, now()) else null end
   where id = p_task_id;

  if v_call is not null and v_item is not null and ((p_status = 'done') <> (v_prev = 'done')) then
    perform public.set_action_item_done(v_call, v_item, p_status = 'done');
  end if;
  return true;
end;
$$;
revoke all on function public.set_task_status(uuid, text, double precision) from public, anon;
grant execute on function public.set_task_status(uuid, text, double precision) to authenticated, service_role;
