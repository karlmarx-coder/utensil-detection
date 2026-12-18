-- Run ONCE in a fresh Supabase project before registering the two test accounts.
begin;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'user' check(role in ('user','admin')),
  active boolean not null default true,
  joined_at timestamptz not null default now()
);
create function public.new_exam_profile() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  insert into public.profiles(id) values (new.id);
  return new;
end $$;
revoke all on function public.new_exam_profile() from public,anon,authenticated;
create trigger exam_profile after insert on auth.users for each row execute function public.new_exam_profile();
insert into public.profiles(id) select id from auth.users on conflict do nothing;
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  model text not null check(char_length(model) between 1 and 100),
  source text not null check(char_length(source) between 1 and 300),
  threshold real not null check(threshold between 0 and 1),
  ms double precision not null check(ms between 0 and 3600000),
  boxes jsonb not null check(jsonb_typeof(boxes)='array' and jsonb_array_length(boxes)<=300),
  counts jsonb not null check(jsonb_typeof(counts)='object'),
  total integer generated always as (jsonb_array_length(boxes)) stored,
  unique(id,owner)
);
create index runs_by_user on public.runs(owner,created_at desc);
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  owner uuid not null default auth.uid(),
  note text not null check(char_length(btrim(note)) between 1 and 500),
  created_at timestamptz not null default now(),
  foreign key(run_id,owner) references public.runs(id,owner) on delete cascade
);
alter table public.profiles enable row level security;
alter table public.runs enable row level security;
alter table public.feedback enable row level security;
revoke all on public.profiles,public.runs,public.feedback from public,anon,authenticated;
grant select on public.profiles,public.runs,public.feedback to authenticated;
grant insert(model,source,threshold,ms,boxes,counts) on public.runs to authenticated;
grant insert(run_id,note) on public.feedback to authenticated;
-- Avoid recursive profile policies. Only test the caller's own status.
create function public.exam_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active and role='admin')
$$;
create function public.exam_active() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active)
$$;
create function public.set_exam_access(target uuid, enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.exam_admin() then raise exception 'Administrator required'; end if;
  update public.profiles set active=enabled where id=target and role='user' and id<>auth.uid();
  if not found then raise exception 'Choose a regular account'; end if;
end $$;
revoke all on function public.exam_admin(),public.exam_active(),public.set_exam_access(uuid,boolean) from public,anon,authenticated;
grant execute on function public.exam_admin(),public.exam_active(),public.set_exam_access(uuid,boolean) to authenticated;
create policy read_profile on public.profiles for select to authenticated
  using (id=auth.uid() or public.exam_admin());
create policy read_runs on public.runs for select to authenticated
  using (owner=auth.uid() and public.exam_active());
create policy add_runs on public.runs for insert to authenticated
  with check (owner=auth.uid() and public.exam_active());
create policy read_feedback on public.feedback for select to authenticated
  using (owner=auth.uid() and public.exam_active());
create policy add_feedback on public.feedback for insert to authenticated
  with check (owner=auth.uid() and public.exam_active());

alter table public.profiles add column full_name text, add column email text;
alter table public.runs add column mode text not null default 'unknown'
  check(mode in ('single','batch','camera','unknown'));
alter table public.feedback add column issue text not null default 'Other'
  check(char_length(issue) between 1 and 70);
update public.profiles p set full_name=left(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1)),80),
  email=u.email from auth.users u where p.id=u.id;
create or replace function public.new_exam_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(id,full_name,email)
    values (new.id,left(coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'),''),split_part(new.email,'@',1)),80),new.email)
    on conflict(id) do update set email=excluded.email,full_name=excluded.full_name;
  return new;
end $$;
create trigger exam_profile_update after update of email,raw_user_meta_data on auth.users
  for each row execute function public.new_exam_profile();
grant insert(mode) on public.runs to authenticated;
grant insert(issue) on public.feedback to authenticated;
create policy admin_feedback on public.feedback for select to authenticated using(public.exam_admin());
create function public.set_exam_role(target uuid,new_role text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.exam_admin() or target=auth.uid() or new_role not in ('admin','user') then
    raise exception 'Only administrators can change another active account';
  end if;
  update public.profiles set role=new_role where id=target and active;
  if not found then raise exception 'Choose an active account'; end if;
end $$;
revoke all on function public.set_exam_role(uuid,text) from public,anon,authenticated;
grant execute on function public.set_exam_role(uuid,text) to authenticated;
commit;

-- After confirming your account, run this separately with your own UUID.
-- update public.profiles set role='admin' where id='YOUR-ADMIN-ACCOUNT-UUID';
