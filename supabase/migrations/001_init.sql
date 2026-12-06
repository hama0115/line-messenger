-- LINE schedule coordination bot schema

create extension if not exists "pgcrypto";

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  line_group_id text not null unique,
  name text,
  target_month text, -- YYYY-MM
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  line_user_id text,
  display_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, display_name)
);

create index if not exists members_group_id_idx on members(group_id);
create index if not exists members_line_user_id_idx on members(line_user_id);

create table if not exists availability (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  date date not null,
  status text not null check (status in ('free', 'busy', 'maybe')),
  raw_text text,
  time_note text, -- e.g. 夜から / PM / 18時以降
  updated_at timestamptz not null default now(),
  unique (group_id, member_id, date)
);

create index if not exists availability_group_date_idx on availability(group_id, date);

create table if not exists proposals (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  candidate_dates jsonb not null default '[]'::jsonb,
  summary_text text not null,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists proposals_group_id_idx on proposals(group_id);

create table if not exists message_logs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references groups(id) on delete set null,
  line_group_id text,
  user_id text,
  text text not null,
  intent text,
  handled boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists message_logs_group_id_idx on message_logs(group_id);
