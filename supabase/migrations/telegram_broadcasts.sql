-- Subscribers the bot is allowed to message, plus CRM broadcast history.
-- Run once in the Supabase SQL editor for an existing project.

create table if not exists public.telegram_subscribers (
  chat_id bigint primary key,
  username text,
  first_name text,
  last_name text,
  language_code text,
  source text not null default 'start',
  is_blocked boolean not null default false,
  blocked_at timestamptz,
  last_seen_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists telegram_subscribers_active_idx
  on public.telegram_subscribers (is_blocked, last_seen_at desc);

create table if not exists public.telegram_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  photo_url text,
  button_text text,
  button_url text,
  include_app_button boolean not null default true,
  status text not null default 'sending',
  audience_count integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  blocked_count integer not null default 0,
  created_by text,
  created_at timestamptz not null default timezone('utc', now()),
  finished_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists telegram_broadcasts_created_at_idx
  on public.telegram_broadcasts (created_at desc);

create table if not exists public.telegram_broadcast_deliveries (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.telegram_broadcasts(id) on delete cascade,
  chat_id bigint not null,
  status text not null default 'pending',
  error text,
  created_at timestamptz not null default timezone('utc', now()),
  unique (broadcast_id, chat_id)
);

create index if not exists telegram_broadcast_deliveries_pending_idx
  on public.telegram_broadcast_deliveries (broadcast_id, status);

drop trigger if exists telegram_subscribers_set_updated_at on public.telegram_subscribers;
create trigger telegram_subscribers_set_updated_at
before update on public.telegram_subscribers
for each row execute function public.set_updated_at();

drop trigger if exists telegram_broadcasts_set_updated_at on public.telegram_broadcasts;
create trigger telegram_broadcasts_set_updated_at
before update on public.telegram_broadcasts
for each row execute function public.set_updated_at();

alter table public.telegram_subscribers enable row level security;
alter table public.telegram_broadcasts enable row level security;
alter table public.telegram_broadcast_deliveries enable row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['telegram_subscribers', 'telegram_broadcasts', 'telegram_broadcast_deliveries']
  loop
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = table_name
        and policyname = 'Service role full access on ' || table_name
    ) then
      execute format(
        'create policy %I on public.%I for all using (auth.role() = ''service_role'') with check (auth.role() = ''service_role'')',
        'Service role full access on ' || table_name,
        table_name
      );
    end if;
  end loop;
end;
$$;
