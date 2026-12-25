begin;
alter table public.chat_messages add column reply_to uuid references public.chat_messages(id) on delete set null, add column edited_at timestamptz, add column deleted_at timestamptz;
alter table public.chat_space_messages add column reply_to uuid references public.chat_space_messages(id) on delete set null, add column edited_at timestamptz, add column deleted_at timestamptz;
create function public.chat_message_action(p_space boolean,p_id uuid,p_body text,p_delete boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then return false; end if;
 if not p_delete and (p_body is null or char_length(trim(p_body)) not between 1 and 4000) then return false; end if;
 if p_space then
 update public.chat_space_messages set body=case when p_delete then '[Message supprimé]' else trim(p_body) end, edited_at=now(),deleted_at=case when p_delete then now() else null end
 where id=p_id and sender_id=auth.uid() and deleted_at is null and public.chat_is_space_member(space_id);
 else
 update public.chat_messages m set body=case when p_delete then '[Message supprimé]' else trim(p_body) end, edited_at=now(),deleted_at=case when p_delete then now() else null end
 where m.id=p_id and m.sender_id=auth.uid() and m.deleted_at is null and exists(select 1 from public.chat_requests r where r.id=m.request_id and r.state='accepted' and (r.sender_id=auth.uid() or r.recipient_id=auth.uid()));
 end if;
 return found;
end $$;
create table public.chat_reactions (
 space boolean not null, message_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade, emoji text not null check(emoji in ('👍','❤️','😂','🎉','😮','😢')), primary key(space,message_id,user_id,emoji)
);
alter table public.chat_reactions enable row level security;
revoke all on public.chat_reactions from public,anon,authenticated;
create function public.chat_reaction_access(p_space boolean,p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and case when p_space then exists(select 1 from public.chat_space_messages m where m.id=p_id and m.deleted_at is null and public.chat_is_space_member(m.space_id)) else exists(select 1 from public.chat_messages m join public.chat_requests r on r.id=m.request_id where m.id=p_id and m.deleted_at is null and r.state='accepted' and (r.sender_id=auth.uid() or r.recipient_id=auth.uid())) end
$$;
create function public.chat_toggle_reaction(p_space boolean,p_id uuid,p_emoji text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not public.chat_reaction_access(p_space,p_id) or p_emoji not in ('👍','❤️','😂','🎉','😮','😢') then return false; end if;
 delete from public.chat_reactions where space=p_space and message_id=p_id and user_id=auth.uid() and emoji=p_emoji;
 if not found then insert into public.chat_reactions values(p_space,p_id,auth.uid(),p_emoji) on conflict do nothing; end if;
 return true;
end $$;
create function public.chat_reaction_list(p_space boolean,p_ids uuid[]) returns table(message_id uuid,emoji text,total bigint,mine boolean)
language sql stable security definer set search_path='' as $$
 select r.message_id,r.emoji,count(*),bool_or(r.user_id=auth.uid()) from public.chat_reactions r
 where r.space=p_space and r.message_id=any(p_ids) and public.chat_reaction_access(p_space,r.message_id)
 group by r.message_id,r.emoji
$$;
create function public.chat_space_history_v2(p_space uuid)
returns table(id uuid,sender_id uuid,body text,created_at timestamptz,display_name text,avatar text,reply_to uuid,edited_at timestamptz,deleted_at timestamptz)
language sql stable security definer set search_path='' as $$
 select m.id,m.sender_id,m.body,m.created_at,coalesce(p.display_name,'Compte Motamii'),p.avatar_url::text,m.reply_to,m.edited_at,m.deleted_at
 from (select * from public.chat_space_messages where space_id=p_space and public.chat_is_space_member(p_space) order by created_at desc,id desc limit 100) m
 left join public.motamii_profiles p on p.user_id=m.sender_id order by m.created_at,m.id
$$;
create function public.chat_validate_reply() returns trigger language plpgsql set search_path='' as $$
begin
 if new.reply_to is not null then
 if tg_table_name='chat_messages' then
 if not exists(select 1 from public.chat_messages m where m.id=new.reply_to and m.request_id=new.request_id) then raise exception 'Réponse invalide'; end if;
 else
 if not exists(select 1 from public.chat_space_messages m where m.id=new.reply_to and m.space_id=new.space_id) then raise exception 'Réponse invalide'; end if;
 end if;
 end if;
 return new;
end $$;
create trigger chat_direct_reply before insert on public.chat_messages for each row execute function public.chat_validate_reply();
create trigger chat_space_reply before insert on public.chat_space_messages for each row execute function public.chat_validate_reply();
revoke all on function public.chat_message_action(boolean,uuid,text,boolean),public.chat_reaction_access(boolean,uuid),public.chat_toggle_reaction(boolean,uuid,text),public.chat_reaction_list(boolean,uuid[]),public.chat_space_history_v2(uuid),public.chat_validate_reply() from public;
grant execute on function public.chat_message_action(boolean,uuid,text,boolean),public.chat_toggle_reaction(boolean,uuid,text),public.chat_reaction_list(boolean,uuid[]),public.chat_space_history_v2(uuid) to authenticated;
commit;
