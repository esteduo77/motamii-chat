begin;
create or replace function public.chat_group_signal(p_call uuid,p_session uuid,p_target uuid,p_target_session uuid,p_payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_target=auth.uid() or octet_length(p_payload::text)>65536 or not exists(
 select 1 from public.chat_group_calls c
 join public.chat_group_participants a on a.call_id=c.id
 join public.chat_group_participants b on b.call_id=c.id
 where c.id=p_call and not c.ended and public.chat_is_space_member(c.space_id)
 and a.user_id=auth.uid() and a.session_id=p_session and b.user_id=p_target and b.session_id=p_target_session
 and a.seen_at>now()-interval '30 seconds' and b.seen_at>now()-interval '30 seconds'
 and exists(select 1 from public.chat_space_members m where m.space_id=c.space_id and m.user_id=p_target)
 ) then raise exception 'Appel indisponible'; end if;
 insert into public.chat_group_signals(call_id,sender_id,target_id,sender_session,target_session,payload)
 values(p_call,auth.uid(),p_target,p_session,p_target_session,p_payload);
end $$;
commit;
