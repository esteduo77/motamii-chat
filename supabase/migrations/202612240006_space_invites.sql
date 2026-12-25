create function public.chat_add_space_member(p_space uuid, p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role in ('owner','admin')) then return false; end if;
 select user_id into v_user from public.motamii_profiles where lower(share_code::text)=lower(trim(p_code)) limit 1;
 if v_user is null then return false; end if;
 insert into public.chat_space_members(space_id,user_id,role) values(p_space,v_user,'member') on conflict do nothing;
 return true;
end $$;
create function public.chat_space_member_list(p_space uuid)
returns table(user_id uuid, display_name text, role text)
language sql stable security definer set search_path = '' as $$
 select m.user_id, coalesce(p.display_name,'Compte Motamii'), m.role
 from public.chat_space_members m left join public.motamii_profiles p on p.user_id=m.user_id
 where m.space_id=p_space and public.chat_is_space_member(p_space);
$$;
create function public.chat_set_space_role(p_space uuid,p_user uuid,p_role text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if p_role not in ('admin','member') or not exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role='owner') then return false; end if;
 update public.chat_space_members set role=p_role where space_id=p_space and user_id=p_user and role<>'owner';
 return found;
end $$;
revoke all on function public.chat_add_space_member(uuid,text), public.chat_space_member_list(uuid), public.chat_set_space_role(uuid,uuid,text) from public;
grant execute on function public.chat_add_space_member(uuid,text), public.chat_space_member_list(uuid), public.chat_set_space_role(uuid,uuid,text) to authenticated;
