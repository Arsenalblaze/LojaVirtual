create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null unique,
  phone text not null default '',
  role text not null default 'client' check (role in ('client', 'admin', 'super_admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  price numeric(12, 2) not null check (price >= 0),
  image text not null default '',
  featured boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  number integer not null,
  date date not null,
  note text not null default '',
  status text not null default 'A aguardar'
    check (status in ('A aguardar', 'Confirmada', 'Em atendimento', 'Concluída', 'Cancelada')),
  total numeric(12, 2) not null check (total >= 0),
  created_at timestamptz not null default now(),
  unique (date, number)
);

create table if not exists public.booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  name text not null,
  price numeric(12, 2) not null check (price >= 0)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  body text not null,
  reply text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_settings (
  id integer primary key check (id = 1),
  name text not null default 'BarbeariaLux',
  tagline text not null default 'O teu estilo, a nossa prioridade.',
  address text not null default 'Endereço a definir pelo administrador',
  phone text not null default '923 000 000',
  whatsapp text not null default '244923000000',
  email text not null default 'contacto@barbearialux.ao',
  instagram text not null default '',
  facebook text not null default '',
  hours text not null default 'Segunda a Sábado • 08h00 às 18h00',
  announcement text not null default 'BarbeariaLux — O teu estilo, a nossa prioridade.'
);

create or replace function public.create_booking(
  p_user_id uuid,
  p_date date,
  p_note text,
  p_service_ids uuid[]
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_number integer;
  v_booking_id uuid;
  v_total numeric(12, 2);
begin
  if p_date < current_date or p_date > current_date + 180 then
    raise exception 'A data da marcação é inválida.';
  end if;
  if coalesce(array_length(p_service_ids, 1), 0) = 0 then
    raise exception 'Seleciona pelo menos um serviço.';
  end if;
  if (select count(distinct value) from unnest(p_service_ids) as value)
     <> array_length(p_service_ids, 1) then
    raise exception 'Existem serviços repetidos.';
  end if;
  if (select count(*) from public.services
      where id = any(p_service_ids) and active) <> array_length(p_service_ids, 1) then
    raise exception 'Um ou mais serviços já não estão disponíveis.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_date::text));
  select coalesce(max(number), 0) + 1 into v_number
    from public.bookings where date = p_date;
  select sum(price) into v_total from public.services where id = any(p_service_ids);

  insert into public.bookings (user_id, number, date, note, total)
    values (p_user_id, v_number, p_date, coalesce(p_note, ''), v_total)
    returning id into v_booking_id;

  insert into public.booking_items (booking_id, service_id, name, price)
    select v_booking_id, id, name, price from public.services where id = any(p_service_ids);

  insert into public.notifications (user_id, title, body)
    values (p_user_id, 'Marcação registada',
      'A tua marcação #' || v_number || ' foi registada.');

  return jsonb_build_object('id', v_booking_id, 'number', v_number);
end;
$$;

revoke all on function public.create_booking(uuid, date, text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_booking(uuid, date, text, uuid[]) to service_role;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, email, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'phone', '')
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_items enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.faqs enable row level security;
alter table public.shop_settings enable row level security;

create policy "Profiles are visible to their owner"
  on public.profiles for select to authenticated using (auth.uid() = id);
create policy "Services are publicly readable"
  on public.services for select to anon, authenticated using (true);
create policy "FAQs are publicly readable"
  on public.faqs for select to anon, authenticated using (true);
create policy "Shop settings are publicly readable"
  on public.shop_settings for select to anon, authenticated using (true);
create policy "Bookings are visible to their owner"
  on public.bookings for select to authenticated using (auth.uid() = user_id);
create policy "Booking items are visible to their owner"
  on public.booking_items for select to authenticated
  using (exists (
    select 1 from public.bookings b
    where b.id = booking_id and b.user_id = auth.uid()
  ));
create policy "Messages are visible to their owner"
  on public.messages for select to authenticated using (auth.uid() = user_id);
create policy "Notifications are visible to their owner"
  on public.notifications for select to authenticated using (auth.uid() = user_id);

insert into public.shop_settings (id) values (1) on conflict (id) do nothing;

insert into public.services (name, description, price, image, featured, active)
select seed.name, seed.description, seed.price, seed.image, seed.featured, true
from (values
  ('Degradê (Fade)', 'Acabamento preciso com degradê moderno e personalizado.', 2500,
   'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?auto=format&fit=crop&w=900&q=85', true),
  ('Corte clássico', 'Um visual intemporal, elegante e cuidado ao detalhe.', 2000,
   'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=900&q=85', true),
  ('Taper Fade', 'Transição suave e estilo contemporâneo para qualquer ocasião.', 3000,
   'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=900&q=85', true),
  ('Corte + Barba', 'Corte completo acompanhado de alinhamento e cuidado da barba.', 4000,
   'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=900&q=85', false),
  ('Corte afro', 'Valorizamos a textura natural com definição e acabamento.', 2500,
   'https://images.unsplash.com/photo-1532710093739-9470acff878f?auto=format&fit=crop&w=900&q=85', false),
  ('Barba & acabamento', 'Contornos definidos e acabamento limpo para a tua barba.', 1500,
   'https://images.unsplash.com/photo-1621607512214-68297480165e?auto=format&fit=crop&w=900&q=85', false)
) as seed(name, description, price, image, featured)
where not exists (select 1 from public.services);

insert into public.faqs (question, answer)
select seed.question, seed.answer
from (values
  ('Como posso fazer uma marcação?', 'Cria uma conta, escolhe o corte que pretendes e confirma a tua marcação. Receberás um número na lista de espera.'),
  ('Posso escolher mais de um serviço?', 'Sim. Podes selecionar vários cortes ou serviços na mesma marcação. O valor total será calculado automaticamente.'),
  ('Como acompanho a minha vez?', 'Consulta a lista de espera no site ou entra na tua conta para acompanhar a tua posição.'),
  ('Como posso cancelar uma marcação?', 'Entra em contacto com a barbearia para solicitar o cancelamento da tua marcação.')
) as seed(question, answer)
where not exists (select 1 from public.faqs);
