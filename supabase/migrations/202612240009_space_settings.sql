create function public.chat_update_space(p_space uuid,p_name text,p_image text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role in ('owner','admin')) then return false; end if;
 if p_name is null or char_length(trim(p_name)) not between 1 and 80 then return false; end if;
 if p_image is not null and (p_image !~ '^https://' or char_length(p_image)>2048) then return false; end if;
 update public.chat_spaces set name=trim(p_name),image_url=p_image where id=p_space;
 return found;
end $$;
create function public.chat_pending_space_invitations(p_space uuid)
returns table(user_id uuid,display_name text,created_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select i.user_id,coalesce(p.display_name,'Compte Motamii'),i.created_at
 from public.chat_space_invitations i left join public.motamii_profiles p on p.user_id=i.user_id
 where i.space_id=p_space and exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role in ('owner','admin'))
 order by i.created_at desc;
$$;
create function public.chat_cancel_space_invitation(p_space uuid,p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.chat_space_members where space_id=p_space and user_id=auth.uid() and role in ('owner','admin')) then return false; end if;
 delete from public.chat_space_invitations where space_id=p_space and user_id=p_user;
 return found;
end $$;
revoke all on function public.chat_update_space(uuid,text,text),public.chat_pending_space_invitations(uuid),public.chat_cancel_space_invitation(uuid,uuid) from public;
grant execute on function public.chat_update_space(uuid,text,text),public.chat_pending_space_invitations(uuid),public.chat_cancel_space_invitation(uuid,uuid) to authenticated;
