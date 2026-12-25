create table public.chat_space_invitations (
 space_id uuid not null references public.chat_spaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 invited_by uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(space_id,user_id)
);
alter table public.chat_space_invitations enable row level security;
revoke all on public.chat_space_invitations from anon, authenticated;
create or replace function public.chat_add_space_member(p_space uuid,p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role in ('owner','admin')) then return false; end if;
 select user_id into v_user from public.motamii_profiles where lower(share_code::text)=lower(trim(p_code)) limit 1;
 if v_user is null or exists(select 1 from public.chat_space_members where space_id=p_space and user_id=v_user) then return false; end if;
 insert into public.chat_space_invitations(space_id,user_id,invited_by) values(p_space,v_user,auth.uid()) on conflict do nothing;
 return found;
end $$;
create function public.chat_my_space_invitations() returns table(space_id uuid,name text,invited_by uuid,created_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select i.space_id,s.name,i.invited_by,i.created_at from public.chat_space_invitations i join public.chat_spaces s on s.id=i.space_id where i.user_id=auth.uid() order by i.created_at desc;
$$;
create function public.chat_answer_space_invitation(p_space uuid,p_accept boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or p_accept is null then return false; end if;
 delete from public.chat_space_invitations where space_id=p_space and user_id=auth.uid();
 if not found then return false; end if;
 if p_accept then
 insert into public.chat_space_members(space_id,user_id,role) values(p_space,auth.uid(),'member') on conflict do nothing;
 end if;
 return true;
end $$;
create function public.chat_remove_space_member(p_space uuid,p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor_role text; target_role text;
begin
 if auth.uid() is null then return false; end if;
 select role into actor_role from public.chat_space_members where space_id=p_space and user_id=auth.uid();
 select role into target_role from public.chat_space_members where space_id=p_space and user_id=p_user;
 if target_role is null or target_role='owner' then return false; end if;
 if actor_role is null then return false; end if;
 if p_user<>auth.uid() and not (actor_role='owner' or (actor_role='admin' and target_role='member')) then return false; end if;
 delete from public.chat_space_members where space_id=p_space and user_id=p_user;
 return found;
end $$;
revoke all on function public.chat_add_space_member(uuid,text), public.chat_my_space_invitations(), public.chat_answer_space_invitation(uuid,boolean), public.chat_remove_space_member(uuid,uuid) from public;
grant execute on function public.chat_add_space_member(uuid,text), public.chat_my_space_invitations(), public.chat_answer_space_invitation(uuid,boolean), public.chat_remove_space_member(uuid,uuid) to authenticated;
