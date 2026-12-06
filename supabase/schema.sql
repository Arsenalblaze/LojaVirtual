create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 1 and 240),
  answer text not null check (char_length(answer) between 1 and 5000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  summary text not null check (char_length(summary) between 1 and 240),
  description text not null check (char_length(description) between 1 and 5000),
  dismissed boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.site_settings (
  id boolean primary key default true check (id = true),
  site_name text not null default 'Bué de Alimentos'
    check (char_length(site_name) between 1 and 120),
  contact_phone text not null default '+244 900 000 000'
    check (char_length(contact_phone) <= 40),
  contact_email text not null default 'mercado@email.com'
    check (char_length(contact_email) <= 254),
  location text not null default 'Luanda - Angola'
    check (char_length(location) <= 500)
);

insert into public.site_settings (id)
values (true)
on conflict (id) do nothing;

create index if not exists promotions_active_created_at_idx
  on public.promotions (active, created_at desc);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  price numeric(12, 2) not null check (price >= 0),
  category text not null check (char_length(category) between 1 and 80),
  image_url text,
  description text not null default '',
  location text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists products_active_created_at_idx
  on public.products (active, created_at desc);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid references auth.users (id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  contact_phone text not null check (char_length(contact_phone) between 3 and 40),
  address text not null check (char_length(address) between 1 and 500),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  total numeric(12, 2) not null check (total >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'completed', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx
  on public.orders (created_at desc);

create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  contact_phone text not null default '' check (char_length(contact_phone) <= 40),
  onboarding_completed boolean not null default false,
  notifications_read_at timestamptz not null default 'epoch',
  is_blocked boolean not null default false,
  block_reason text,
  blocked_at timestamptz,
  blocked_by uuid references auth.users (id) on delete set null
);

alter table public.orders
  add column if not exists customer_user_id uuid references auth.users (id) on delete set null;

alter table public.customer_profiles
  add column if not exists is_blocked boolean not null default false,
  add column if not exists block_reason text,
  add column if not exists blocked_at timestamptz,
  add column if not exists blocked_by uuid references auth.users (id) on delete set null;

update public.customer_profiles
set block_reason = null,
    blocked_at = null,
    blocked_by = null
where is_blocked = false
  and (block_reason is not null or blocked_at is not null or blocked_by is not null);

update public.customer_profiles
set block_reason = coalesce(nullif(trim(block_reason), ''), 'Conta bloqueada pela administração.'),
    blocked_at = coalesce(blocked_at, now())
where is_blocked = true
  and (block_reason is null or trim(block_reason) = '' or blocked_at is null);

alter table public.customer_profiles
  drop constraint if exists customer_profiles_block_state_check;

alter table public.customer_profiles
  add constraint customer_profiles_block_state_check
  check ((is_blocked = false and block_reason is null and blocked_at is null)
    or (is_blocked = true and block_reason is not null and trim(block_reason) <> '' and blocked_at is not null));

create index if not exists orders_customer_user_created_at_idx
  on public.orders (customer_user_id, created_at desc);
create index if not exists customer_profiles_blocked_idx
  on public.customer_profiles (is_blocked)
  where is_blocked = true;

create table if not exists public.customer_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create index if not exists customer_favorites_product_id_idx
  on public.customer_favorites (product_id);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  customer_email text not null check (char_length(customer_email) between 3 and 254),
  category text not null check (category in ('duvida', 'reclamacao', 'outro')),
  subject text not null check (char_length(subject) between 3 and 160),
  message text not null check (char_length(message) between 5 and 5000),
  response text,
  status text not null default 'pending' check (status in ('pending', 'answered')),
  responded_by uuid references auth.users (id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((response is null and responded_at is null) or (response is not null and responded_at is not null))
);

create index if not exists support_messages_user_created_at_idx
  on public.support_messages (user_id, created_at desc);
create index if not exists support_messages_status_created_at_idx
  on public.support_messages (status, created_at desc);

alter table public.categories enable row level security;
alter table public.faqs enable row level security;
alter table public.promotions enable row level security;
alter table public.site_settings enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.customer_profiles enable row level security;
alter table public.customer_favorites enable row level security;
alter table public.support_messages enable row level security;

grant usage on schema public to service_role;
grant all on public.categories, public.faqs, public.promotions, public.site_settings, public.products, public.orders, public.customer_profiles, public.customer_favorites, public.support_messages to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
