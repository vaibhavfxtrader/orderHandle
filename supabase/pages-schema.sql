-- Schema for the GitHub Pages client-side Supabase app (no server).
-- Supabase Auth handles sign-in; `profiles` holds role + permissions keyed to
-- the auth user, and `orders` shares one list across all devices.
--
-- Run after supabase/schema.sql (or standalone) in the SQL editor. Disable
-- public email sign-ups in Authentication > Providers. Staff accounts are added
-- by the owner in the Supabase dashboard. The service_role key stays server-side;
-- the browser uses the anon (publishable) key with RLS.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  username text not null,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  can_mark boolean not null default false,
  can_upload boolean not null default false,
  approved boolean not null default false,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id bigint generated always as identity primary key,
  order_no text not null,
  customer text not null default '',
  color text not null,
  size text not null default '',
  notes text not null default '',
  urgent boolean not null default false,
  stage integer not null default 1,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lines jsonb not null default '[]',
  events jsonb not null default '[]'
);

-- Auto-create a profile when the owner adds an auth user in the dashboard.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, username, approved)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'username', new.email), false)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.orders enable row level security;

-- SECURITY DEFINER avoids recursive profile RLS checks inside policies.
create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and approved and not removed)
$$;

-- profiles: authenticated users can read profiles; only owners can update
-- permissions/approval. There is deliberately no self-update policy, so a
-- staff member cannot escalate their own role or permissions.
create policy profiles_read on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_owner());
create policy profiles_update_owner on public.profiles
  for update to authenticated using (public.is_owner())
  with check (public.is_owner());

-- Only approved, active staff and owners can read the shared list.
create policy orders_read on public.orders
  for select to authenticated using (
    exists (select 1 from public.profiles p
            where p.id = auth.uid() and p.approved and not p.removed)
  );
create policy orders_insert on public.orders
  for insert to authenticated with check (
    exists (select 1 from public.profiles p
            where p.id = auth.uid() and p.approved and not p.removed
              and (p.role = 'owner' or p.can_upload))
  );
create policy orders_update on public.orders
  for update to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.approved and not p.removed
                   and (p.role = 'owner' or p.can_mark)))
  with check (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.approved and not p.removed
                   and (p.role = 'owner' or p.can_mark)));
create policy orders_delete on public.orders
  for delete to authenticated using (public.is_owner());

-- Push live changes to every signed-in client. Supabase only sends changes for
-- tables in the realtime publication, and RLS still filters what each user sees.
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.orders;
