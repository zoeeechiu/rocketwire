-- RocketWire version history
-- Run once: Supabase dashboard > SQL Editor > New query > paste > Run.
-- Only adds a new table. Existing projects are not touched. Safe to run again.

create table if not exists public.project_versions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id  text not null,
  message     text not null,
  hash        text not null,
  summary     jsonb not null default '{}'::jsonb,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists project_versions_list
  on public.project_versions (user_id, project_id, created_at desc);

-- Each account can only see, add and delete its own history
alter table public.project_versions enable row level security;
grant select, insert, delete on public.project_versions to authenticated;

drop policy if exists "own versions: read" on public.project_versions;
create policy "own versions: read" on public.project_versions
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own versions: add" on public.project_versions;
create policy "own versions: add" on public.project_versions
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "own versions: delete" on public.project_versions;
create policy "own versions: delete" on public.project_versions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Keep the newest 100 versions of each project
create or replace function public.trim_project_versions()
returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.project_versions
  where id in (
    select v.id from public.project_versions v
    where v.user_id = new.user_id and v.project_id = new.project_id
    order by v.created_at desc, v.id desc
    offset 100
  );
  return null;
end $$;

drop trigger if exists trim_project_versions on public.project_versions;
create trigger trim_project_versions
  after insert on public.project_versions
  for each row execute function public.trim_project_versions();
