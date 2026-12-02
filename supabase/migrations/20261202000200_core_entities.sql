-- Phase 1.2: clients, offers, frameworks + join tables

create table public.clients (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  company    text,
  status     text not null default 'lead' check (status in ('lead','active','past')),
  industry   text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.clients is 'Consulting clients and leads.';

create table public.offers (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  description  text,
  price_range  text,
  deliverables jsonb not null default '[]'::jsonb,
  ideal_client text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.offers is 'Productised offers. Linked to a searchable note once one is ingested (note_id added later).';

create table public.frameworks (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  description text,
  body        text,
  use_when    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.frameworks is 'Frameworks / playbooks. Related offers live in framework_offers.';

create table public.framework_offers (
  framework_id uuid not null references public.frameworks(id) on delete cascade,
  offer_id     uuid not null references public.offers(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (framework_id, offer_id)
);

create table public.client_frameworks (
  client_id    uuid not null references public.clients(id) on delete cascade,
  framework_id uuid not null references public.frameworks(id) on delete cascade,
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  applied_at   date not null default current_date,
  notes        text,
  created_at   timestamptz not null default now(),
  primary key (client_id, framework_id)
);
comment on table public.client_frameworks is 'Which frameworks were used with which client (drives usage counts).';
