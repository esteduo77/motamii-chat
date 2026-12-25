begin;
create table public.chat_group_calls (
 id uuid primary key default gen_random_uuid(),
 space_id uuid not null references public.chat_spaces(id) on delete cascade,
 mode text not null check(mode in ('audio','video')),
 ended boolean not null default false
);
create unique index chat_group_call_active on public.chat_group_calls(space_id) where not ended;
create table public.chat_group_participants (
 call_id uuid not null references public.chat_group_calls(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null,
 joined_at timestamptz not null default now(),
 seen_at timestamptz not null default now(),
 primary key(call_id,user_id)
);
create table public.chat_group_signals (
 id bigint generated always as identity primary key,
 call_id uuid not null references public.chat_group_calls(id) on delete cascade,
 sender_id uuid not null references auth.users(id),
 target_id uuid not null references auth.users(id),
 target_session uuid not null,
 sender_session uuid not null,
 payload jsonb not null
);
alter table public.chat_group_calls enable row level security;
alter table public.chat_group_participants enable row level security;
alter table public.chat_group_signals enable row level security;
revoke all on public.chat_group_calls,public.chat_group_participants,public.chat_group_signals from anon,authenticated;
grant select on public.chat_group_calls,public.chat_group_participants,public.chat_group_signals to authenticated;
create policy group_call_read on public.chat_group_calls for select to authenticated using(public.chat_is_space_member(space_id));
create policy group_part_read on public.chat_group_participants for select to authenticated using(exists(select 1 from public.chat_group_calls c where c.id=call_id and public.chat_is_space_member(c.space_id)));
create policy group_signal_read on public.chat_group_signals for select to authenticated using(target_id=auth.uid() and exists(select 1 from public.chat_group_calls c where c.id=call_id and public.chat_is_space_member(c.space_id)));
create index on public.chat_group_signals(call_id,target_id,id);
create function public.chat_group_join(p_space uuid,p_mode text,p_session uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if auth.uid() is null or not public.chat_is_space_member(p_space) or p_mode not in ('audio','video') or p_session is null then raise exception 'Accès refusé'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_space::text,0));
 select id into v_id from public.chat_group_calls where space_id=p_space and not ended;
 if v_id is null then
 insert into public.chat_group_calls(space_id,mode) values(p_space,p_mode) returning id into v_id;
 end if;
 delete from public.chat_group_participants where call_id=v_id and seen_at<now()-interval '30 seconds';
 if not exists(select 1 from public.chat_group_participants where call_id=v_id and user_id=auth.uid()) and
 (select count(*) from public.chat_group_participants where call_id=v_id)>=6 then raise exception 'Appel complet'; end if;
 insert into public.chat_group_participants(call_id,user_id,session_id) values(v_id,auth.uid(),p_session)
 on conflict(call_id,user_id) do update set session_id=excluded.session_id,joined_at=now(),seen_at=now();
 return v_id;
end $$;
create function public.chat_group_heartbeat(p_call uuid,p_session uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update public.chat_group_participants p set seen_at=now() from public.chat_group_calls c
 where p.call_id=p_call and p.user_id=auth.uid() and p.session_id=p_session and c.id=p.call_id and not c.ended and public.chat_is_space_member(c.space_id);
 return found;
end $$;
create function public.chat_group_leave(p_call uuid,p_session uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_space uuid;
begin
 select space_id into v_space from public.chat_group_calls where id=p_call;
 if v_space is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_space::text,0));
 delete from public.chat_group_participants where call_id=p_call and user_id=auth.uid() and session_id=p_session;
 if not found then return; end if;
 delete from public.chat_group_participants where call_id=p_call and seen_at<now()-interval '30 seconds';
 if not exists(select 1 from public.chat_group_participants where call_id=p_call) then update public.chat_group_calls set ended=true where id=p_call; end if;
end $$;
create function public.chat_group_signal(p_call uuid,p_session uuid,p_target uuid,p_target_session uuid,p_payload jsonb) returns void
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
revoke all on function public.chat_group_join(uuid,text,uuid),public.chat_group_heartbeat(uuid,uuid),public.chat_group_leave(uuid,uuid),public.chat_group_signal(uuid,uuid,uuid,uuid,jsonb) from public;
grant execute on function public.chat_group_join(uuid,text,uuid),public.chat_group_heartbeat(uuid,uuid),public.chat_group_leave(uuid,uuid),public.chat_group_signal(uuid,uuid,uuid,uuid,jsonb) to authenticated;
commit;
