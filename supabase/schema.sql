-- Supabase (Postgres) schema for Gemstone Orders.
-- Run this once in the Supabase SQL editor (or via psql) before deploying.
--
-- The Node server uses the service_role key, which bypasses RLS, so row-level
-- security is left off here. Never expose the service_role key to the browser.

create table if not exists users (
  id integer primary key,
  username text not null unique,
  password_hash text not null,
  role text not null default 'staff',
  can_mark boolean not null default false,
  can_upload boolean not null default false,
  approved boolean not null default true,
  created_at timestamptz not null default now(),
  removed boolean not null default false
);

create table if not exists orders (
  id integer primary key,
  order_no text not null,
  customer text not null default '',
  color text not null,
  size text not null default '',
  notes text not null default '',
  urgent boolean not null default false,
  stage integer not null default 1,
  created_by integer not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  lines jsonb not null default '[]',
  events jsonb not null default '[]'
);

create table if not exists sessions (
  token text primary key,
  user_id integer not null references users(id) on delete cascade,
  expires_at bigint not null
);

create table if not exists meta (
  key text primary key,
  value integer not null
);
