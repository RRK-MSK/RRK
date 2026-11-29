create extension if not exists "pgcrypto";

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  full_name text not null,
  telegram text,
  phone text,
  email text,
  source text,
  status text default 'Новый',
  tags text[] not null default '{}',
  visits_count integer not null default 0,
  total_paid_rub integer not null default 0,
  unpaid_rub integer not null default 0,
  next_event_title text,
  next_event_at timestamptz,
  first_contact_at timestamptz,
  note text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  description text,
  category text,
  city text default 'Москва',
  host text,
  status text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  price_rub integer not null default 0,
  price_label text,
  venue_address text,
  venue_map_url text,
  capacity integer not null default 10,
  booked_count integer not null default 0,
  paid_count integer not null default 0,
  pending_count integer not null default 0,
  waitlist_count integer not null default 0,
  is_published boolean not null default false,
  booking_mode text not null default 'payment',
  card_color text not null default 'standard',
  card_animation text not null default 'none',
  purchase_email_message text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  source text,
  status text not null default 'Активна',
  payment_status text not null default 'Ждет оплату',
  confirmation_status text not null default 'Ожидает',
  note text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (participant_id, event_id)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid references public.participants(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  enrollment_id uuid references public.enrollments(id) on delete set null,
  amount_rub integer not null default 0,
  method text,
  status text not null default 'Ждет',
  note text,
  paid_at timestamptz default timezone('utc', now()),
  external_payment_id text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.revenue_audit_log (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid references public.payments(id) on delete set null,
  participant_id uuid references public.participants(id) on delete set null,
  enrollment_id uuid references public.enrollments(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  direction text not null check (direction in ('plus', 'minus', 'neutral')),
  operation_type text not null,
  amount_rub integer not null default 0,
  reason text,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_at timestamptz default timezone('utc', now()),
  category text not null,
  description text,
  amount_rub integer not null default 0,
  period_label text,
  status text not null default 'План',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid references public.participants(id) on delete set null,
  author_name text,
  source text,
  text text not null,
  rating integer check (rating between 1 and 5),
  status text not null default 'Новый',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent integer not null check (discount_percent > 0 and discount_percent <= 100),
  description text,
  applicable_services text[] default '{"all"}',
  is_single_use boolean not null default true,
  usage_limit integer,
  is_active boolean not null default true,
  valid_from timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.promo_code_usages (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  order_id text not null,
  used_at timestamptz not null default timezone('utc', now()),
  unique(promo_code_id, participant_id)
);

create table if not exists public.event_price_tiers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  seat_from integer not null check (seat_from > 0),
  seat_to integer check (seat_to is null or seat_to >= seat_from),
  price_rub integer not null check (price_rub >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.site_media (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('hero', 'gallery')),
  media_type text not null check (media_type in ('image', 'video')),
  storage_path text not null,
  poster_path text,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists site_media_section_sort_idx
  on public.site_media (section, sort_order, created_at);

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

alter table public.payments 
  add column if not exists promo_code_id uuid references public.promo_codes(id) on delete set null,
  add column if not exists discount_amount_rub integer default 0,
  add column if not exists enrollment_id uuid references public.enrollments(id) on delete set null,
  add column if not exists note text;

create index if not exists payments_participant_event_idx on public.payments(participant_id, event_id);
create index if not exists payments_enrollment_idx on public.payments(enrollment_id);
create index if not exists revenue_audit_log_created_at_idx on public.revenue_audit_log(created_at desc);
create index if not exists revenue_audit_log_payment_idx on public.revenue_audit_log(payment_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create or replace function public.sync_event_counters(target_event_id uuid)
returns void
language plpgsql
as $$
begin
  update public.events
  set
    booked_count = (
      select count(*)
      from public.enrollments en
      where en.event_id = target_event_id
        and lower(coalesce(en.status, '')) not like '%wait%'
        and lower(coalesce(en.status, '')) not like '%ожидани%'
        and lower(coalesce(en.status, '')) not like '%cancel%'
        and lower(coalesce(en.status, '')) not like '%отмен%'
    ),
    paid_count = (
      select count(*)
      from public.enrollments en
      where en.event_id = target_event_id
        and lower(coalesce(en.status, '')) not like '%wait%'
        and lower(coalesce(en.status, '')) not like '%ожидани%'
        and lower(coalesce(en.status, '')) not like '%cancel%'
        and lower(coalesce(en.status, '')) not like '%отмен%'
        and (
          lower(coalesce(en.payment_status, '')) like '%paid%'
          or lower(coalesce(en.payment_status, '')) like '%оплач%'
        )
    ),
    pending_count = (
      select count(*)
      from public.enrollments en
      where en.event_id = target_event_id
        and lower(coalesce(en.status, '')) not like '%wait%'
        and lower(coalesce(en.status, '')) not like '%ожидани%'
        and lower(coalesce(en.status, '')) not like '%cancel%'
        and lower(coalesce(en.status, '')) not like '%отмен%'
        and lower(coalesce(en.payment_status, '')) in (
          'pending',
          'waiting_payment',
          'unpaid',
          'manual_check',
          'ждет',
          'ждет оплату',
          'ожидает'
        )
    ),
    waitlist_count = (
      select count(*)
      from public.enrollments en
      where en.event_id = target_event_id
        and (
          lower(coalesce(en.status, '')) like '%wait%'
          or lower(coalesce(en.status, '')) like '%ожидани%'
        )
    )
  where id = target_event_id;
end;
$$;

create or replace function public.handle_enrollment_event_counters()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    perform public.sync_event_counters(old.event_id);
    return old;
  end if;

  perform public.sync_event_counters(new.event_id);

  if tg_op = 'UPDATE' and old.event_id is distinct from new.event_id then
    perform public.sync_event_counters(old.event_id);
  end if;

  return new;
end;
$$;

drop trigger if exists participants_set_updated_at on public.participants;
create trigger participants_set_updated_at
before update on public.participants
for each row execute function public.set_updated_at();

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
before update on public.events
for each row execute function public.set_updated_at();

drop trigger if exists enrollments_set_updated_at on public.enrollments;
create trigger enrollments_set_updated_at
before update on public.enrollments
for each row execute function public.set_updated_at();

drop trigger if exists enrollments_sync_event_counters on public.enrollments;
create trigger enrollments_sync_event_counters
after insert or update or delete on public.enrollments
for each row execute function public.handle_enrollment_event_counters();

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

drop trigger if exists expenses_set_updated_at on public.expenses;
create trigger expenses_set_updated_at
before update on public.expenses
for each row execute function public.set_updated_at();

drop trigger if exists reviews_set_updated_at on public.reviews;
create trigger reviews_set_updated_at
before update on public.reviews
for each row execute function public.set_updated_at();

drop trigger if exists promo_codes_set_updated_at on public.promo_codes;
create trigger promo_codes_set_updated_at
before update on public.promo_codes
for each row execute function public.set_updated_at();

drop trigger if exists event_price_tiers_set_updated_at on public.event_price_tiers;
create trigger event_price_tiers_set_updated_at
before update on public.event_price_tiers
for each row execute function public.set_updated_at();

drop trigger if exists site_media_set_updated_at on public.site_media;
create trigger site_media_set_updated_at
before update on public.site_media
for each row execute function public.set_updated_at();

drop trigger if exists telegram_subscribers_set_updated_at on public.telegram_subscribers;
create trigger telegram_subscribers_set_updated_at
before update on public.telegram_subscribers
for each row execute function public.set_updated_at();

drop trigger if exists telegram_broadcasts_set_updated_at on public.telegram_broadcasts;
create trigger telegram_broadcasts_set_updated_at
before update on public.telegram_broadcasts
for each row execute function public.set_updated_at();

alter publication supabase_realtime add table public.participants;
alter publication supabase_realtime add table public.events;
alter publication supabase_realtime add table public.enrollments;
alter publication supabase_realtime add table public.payments;
alter publication supabase_realtime add table public.revenue_audit_log;
alter publication supabase_realtime add table public.expenses;
alter publication supabase_realtime add table public.reviews;
alter publication supabase_realtime add table public.promo_codes;
alter publication supabase_realtime add table public.promo_code_usages;
alter publication supabase_realtime add table public.event_price_tiers;

alter table public.participants enable row level security;
alter table public.events enable row level security;
alter table public.enrollments enable row level security;
alter table public.payments enable row level security;
alter table public.revenue_audit_log enable row level security;
alter table public.expenses enable row level security;
alter table public.reviews enable row level security;
alter table public.promo_codes enable row level security;
alter table public.promo_code_usages enable row level security;
alter table public.event_price_tiers enable row level security;
alter table public.site_media enable row level security;
alter table public.telegram_subscribers enable row level security;
alter table public.telegram_broadcasts enable row level security;
alter table public.telegram_broadcast_deliveries enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'events' and policyname = 'Public can read published events'
  ) then
    create policy "Public can read published events"
    on public.events
    for select
    using (is_published = true);
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'site_media' and policyname = 'Public can read site media'
  ) then
    create policy "Public can read site media"
    on public.site_media
    for select
    using (true);
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit)
values ('site-content', 'site-content', true, 41943040)
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'Public read site-content'
  ) then
    create policy "Public read site-content"
    on storage.objects
    for select
    using (bucket_id = 'site-content');
  end if;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['participants', 'events', 'enrollments', 'payments', 'revenue_audit_log', 'expenses', 'reviews', 'promo_codes', 'promo_code_usages', 'event_price_tiers', 'site_media', 'telegram_subscribers', 'telegram_broadcasts', 'telegram_broadcast_deliveries']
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
