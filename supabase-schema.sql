-- Run once in Supabase Dashboard → SQL Editor.
create table if not exists public.user_data (
  user_id uuid not null references auth.users(id) on delete cascade,
  data_key text not null check (data_key in ('profile', 'saved', 'alerts', 'roadmap')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, data_key)
);

alter table public.user_data enable row level security;
revoke all on table public.user_data from anon;
revoke truncate, references, trigger on table public.user_data from authenticated;

drop policy if exists "Users read own CareerScope data" on public.user_data;
create policy "Users read own CareerScope data" on public.user_data
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users insert own CareerScope data" on public.user_data;
create policy "Users insert own CareerScope data" on public.user_data
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users update own CareerScope data" on public.user_data;
create policy "Users update own CareerScope data" on public.user_data
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete own CareerScope data" on public.user_data;
create policy "Users delete own CareerScope data" on public.user_data
  for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.user_data to authenticated;

