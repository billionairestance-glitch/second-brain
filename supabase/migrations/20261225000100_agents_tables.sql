-- Agents page (2026-12-25), part 1 of 4: tables.
-- The AI employees (Grok Bots) on the map, their departments, permissions, runs, logged work and connector keys.
-- Bots never touch these tables: they call the Edge Function agents-mcp, which uses the bot_* functions of part 3.
-- Rules that must hold whoever writes are triggers in part 2.

create table public.agent_departments (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key                 text check (key ~ '^[a-z]{2,12}$'),
  name                text not null check (name = btrim(name) and char_length(name) between 1 and 20),
  short_name          text check (short_name = btrim(short_name) and char_length(short_name) between 1 and 12),
  about               text not null default '' check (char_length(about) <= 70),
  color               text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  position            double precision not null default extract(epoch from clock_timestamp()),
  is_core             boolean not null default false,
  created_by_agent_id uuid,
  reason              text check (char_length(reason) <= 300),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (owner_id, key),
  check (is_core = (key is not null))
);
comment on table public.agent_departments is 'Departments of the AI team, at most 8 per owner. Every one except Leadership has exactly one head, created with it.';
comment on column public.agent_departments.key is 'Fixed key of a core department (lead = Leadership); null for departments added later.';
comment on column public.agent_departments.short_name is 'Used in the head''s name: Business development -> Head of BD.';
comment on column public.agent_departments.created_by_agent_id is 'The bot that created it; null = the owner.';
comment on column public.agent_departments.reason is 'Why a bot created it.';
create unique index agent_departments_owner_name_idx on public.agent_departments (owner_id, lower(name));

create table public.agents (
  id                   uuid primary key default gen_random_uuid(),
  owner_id             uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug                 text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name                 text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  department_id        uuid references public.agent_departments(id) on delete set null,
  home_department_id   uuid references public.agent_departments(id) on delete set null,
  role                 text not null default 'staff' check (role in ('coo', 'head', 'staff')),
  heads_department_id  uuid references public.agent_departments(id) on delete set null,
  created_by_agent_id  uuid references public.agents(id) on delete set null,
  reason               text check (char_length(reason) <= 300),
  purpose              text not null default '' check (char_length(purpose) <= 400),
  jobs                 text[] not null default '{}',
  tools                text[] not null default '{}',
  cadence              text not null default 'Daily' check (char_length(cadence) <= 60),
  runs_on              text not null default 'Grok' check (char_length(runs_on) <= 40),
  state                text not null default 'planned' check (state in ('planned', 'connected', 'paused')),
  origin               text not null default 'me' check (origin in ('starter', 'me', 'bot', 'connected')),
  is_new               boolean not null default false,
  position             double precision not null default extract(epoch from clock_timestamp()),
  first_connected_at   timestamptz,
  last_seen_at         timestamptz,
  last_run_at          timestamptz,
  grok_conversation_id text check (char_length(grok_conversation_id) <= 200),
  other_chat_at        timestamptz,
  retired_at           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (owner_id, slug),
  check (state <> 'connected' or first_connected_at is not null),
  check (role = 'head' or heads_department_id is null)
);
comment on table public.agents is 'AI employees. A row is a record; the matching Grok Bot is made in Grok and links up with connect_agent.';
comment on column public.agents.department_id is 'Where it works now; null = New arrivals, waiting for a department.';
comment on column public.agents.home_department_id is 'Department it was created in; it returns there when a custom department is removed.';
comment on column public.agents.origin is 'starter = starter team, me = added by the owner, bot = created by a head or the COO, connected = an unknown bot that connected.';
comment on column public.agents.other_chat_at is 'Last call that came from another Grok conversation than the first one. A hint, not proof.';
comment on column public.agents.retired_at is 'Removed from the map. The row and its log are kept, and its slug can not connect again.';
create unique index agents_one_coo_idx on public.agents (owner_id) where role = 'coo' and retired_at is null;
create unique index agents_one_head_idx on public.agents (heads_department_id) where role = 'head' and retired_at is null;

alter table public.agent_departments
  add constraint agent_departments_created_by_agent_id_fkey
  foreign key (created_by_agent_id) references public.agents(id) on delete set null;

create table public.agent_permissions (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  agent_id   uuid not null references public.agents(id) on delete cascade,
  permission text not null check (permission ~ '^[a-z][a-z_]{1,39}$'),
  label      text not null check (char_length(label) between 1 and 80),
  level      text not null default 'none' check (level in ('allow', 'own', 'head', 'ask', 'none')),
  position   smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, permission)
);
comment on table public.agent_permissions is
  'What each agent may do. allow; own = only in the department it heads; head = its head checks first, then the owner decides; ask = the owner decides; none. Only the owner can change a level.';

create table public.agent_runs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  agent_id    uuid not null references public.agents(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 120),
  trigger     text not null default 'chat' check (char_length(trigger) between 1 and 60),
  status      text not null default 'running' check (status in ('running', 'done', 'failed')),
  summary     text check (char_length(summary) <= 2000),
  error       text check (char_length(error) <= 2000),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (agent_id, external_id)
);
comment on table public.agent_runs is 'One row per piece of work a bot reports with start_run / finish_run. external_id makes retries safe.';

create table public.agent_actions (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id        uuid references public.agent_runs(id) on delete set null,
  agent_id      uuid not null references public.agents(id) on delete cascade,
  external_id   text not null check (char_length(external_id) between 1 and 120),
  kind          text not null check (kind in ('research', 'report', 'draft', 'clip', 'edit', 'design', 'post', 'note')),
  permission    text check (permission ~ '^[a-z][a-z_]{1,39}$'),
  title         text not null check (char_length(title) between 1 and 200),
  body          text check (char_length(body) <= 20000),
  url           text check (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2000),
  meta          jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 8192),
  approval      text not null default 'not_needed' check (approval in ('not_needed', 'pending', 'approved', 'rejected')),
  decision_note text check (char_length(decision_note) <= 2000),
  decided_at    timestamptz,
  picked_up_at  timestamptz,
  review        text not null default 'not_needed' check (review in ('not_needed', 'waiting', 'ready', 'changes')),
  review_note   text check (char_length(review_note) <= 2000),
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (agent_id, external_id)
);
comment on table public.agent_actions is 'Work a bot logged. approval is decided only by the owner (decide_agent_action); review is the head''s quality check and never changes approval.';
comment on column public.agent_actions.permission is 'The permission that decided approval when it was logged; null = none was needed.';

create table public.agent_links (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action_id   uuid not null references public.agent_actions(id) on delete cascade,
  entity_type text not null check (entity_type in ('note', 'call', 'client', 'framework', 'offer', 'project', 'task')),
  entity_id   uuid not null,
  direction   text not null check (direction in ('read', 'wrote')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (action_id, entity_type, entity_id, direction)
);
comment on table public.agent_links is 'What an action read or wrote. Targets are checked on insert and links are removed when their target is deleted.';

create table public.agent_keys (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label         text not null default 'Grok' check (char_length(label) between 1 and 40),
  key_hash      text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  key_hint      text not null check (char_length(key_hint) = 4),
  agent_id      uuid references public.agents(id) on delete cascade,
  first_used_at timestamptz,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.agent_keys is 'Connector keys. Only the SHA-256 hash and the last 4 characters are stored; the key itself is shown once in the browser.';

create table public.agent_wake_hooks (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  agent_id        uuid not null unique references public.agents(id) on delete cascade,
  vault_secret_id uuid not null,
  url_host        text not null check (char_length(url_host) between 1 and 253),
  last_status     text check (char_length(last_status) <= 200),
  last_woken_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.agent_wake_hooks is 'Optional Grok webhook that wakes a bot after a decision. The address and its key live in Vault, never here.';

-- Request counter per key. Separate from agent_keys so that counting does not send a Realtime event per call.
create table private.agent_key_usage (
  key_id       uuid primary key references public.agent_keys(id) on delete cascade,
  window_start timestamptz not null default now(),
  calls        int not null default 0
);
alter table private.agent_key_usage enable row level security;
revoke all on table private.agent_key_usage from public, anon, authenticated;

create index agent_departments_created_by_idx on public.agent_departments (created_by_agent_id);
create index agents_department_id_idx on public.agents (department_id);
create index agents_home_department_id_idx on public.agents (home_department_id);
create index agents_heads_department_id_idx on public.agents (heads_department_id);
create index agents_created_by_idx on public.agents (created_by_agent_id);
create index agent_runs_agent_started_idx on public.agent_runs (agent_id, started_at desc);
create index agent_actions_agent_created_idx on public.agent_actions (agent_id, created_at desc);
create index agent_actions_run_id_idx on public.agent_actions (run_id);
create index agent_actions_pending_idx on public.agent_actions (owner_id, created_at) where approval = 'pending';
create index agent_links_entity_idx on public.agent_links (entity_type, entity_id);
create index agent_keys_agent_id_idx on public.agent_keys (agent_id);

do $$
declare t text;
begin
  foreach t in array array['agent_departments', 'agents', 'agent_permissions', 'agent_runs', 'agent_actions',
                           'agent_links', 'agent_keys', 'agent_wake_hooks'] loop
    execute format('create index %I on public.%I (owner_id)', t || '_owner_id_idx', t);
    execute format('create trigger set_owner_id before insert on public.%I for each row execute function private.set_owner_id()', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function private.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)', t || '_owner_all', t);
    execute format('create policy %I on public.%I for all to service_role using (true) with check (true)', t || '_service_role_all', t);
  end loop;
end;
$$;

-- The page updates live. RLS applies to Realtime too.
alter publication supabase_realtime add table
  public.agents, public.agent_departments, public.agent_runs, public.agent_actions, public.agent_keys;
