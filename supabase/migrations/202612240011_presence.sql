begin;
create table public.chat_presence (
 user_id uuid primary key references auth.users(id) on delete cascade,
 last_seen timestamptz not null default now(),
 typing_request uuid references public.chat_requests(id) on delete set null,
 typing_until timestamptz
);
alter table public.chat_presence enable row level security;
revoke all on public.chat_presence from public,anon,authenticated;
create function public.chat_presence_ping(p_request uuid default null,p_typing boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare v_request uuid;
begin
 if auth.uid() is null then return; end if;
 if p_typing and p_request is not null and exists(select 1 from public.chat_requests r where r.id=p_request and r.state='accepted' and (r.sender_id=auth.uid() or r.recipient_id=auth.uid())) then v_request:=p_request; end if;
 insert into public.chat_presence(user_id,last_seen,typing_request,typing_until)
 values(auth.uid(),now(),v_request,case when v_request is not null then now()+interval '6 seconds' else null end)
 on conflict(user_id) do update set last_seen=excluded.last_seen,typing_request=excluded.typing_request,typing_until=excluded.typing_until;
end $$;
create function public.chat_contact_presence() returns table(request_id uuid,last_seen timestamptz,online boolean,typing boolean)
language sql stable security definer set search_path='' as $$
 select r.id,p.last_seen,coalesce(p.last_seen>now()-interval '45 seconds',false),
 coalesce(p.typing_request=r.id and p.typing_until>now(),false)
 from public.chat_requests r left join public.chat_presence p on p.user_id=case when r.sender_id=auth.uid() then r.recipient_id else r.sender_id end
 where auth.uid() is not null and r.state='accepted' and (r.sender_id=auth.uid() or r.recipient_id=auth.uid())
$$;
revoke all on function public.chat_presence_ping(uuid,boolean),public.chat_contact_presence() from public;
grant execute on function public.chat_presence_ping(uuid,boolean),public.chat_contact_presence() to authenticated;
commit;
