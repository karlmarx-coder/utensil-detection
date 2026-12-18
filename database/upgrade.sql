-- Only for an existing installation of the earlier Utensil Web schema.
begin;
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
